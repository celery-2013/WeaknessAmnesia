import { generateId } from "../utils/id";
import {
  DEFAULT_STATS_POLICY, volumeCaseSql, warmupFilterSql, effectiveWeightCaseSql,
  type StatsPolicy,
} from "../domain/stats";
import type {
  DatabaseAdapter, Workout, WorkoutSet, WorkoutSetInput,
  ExerciseGroup, ExerciseEntry, WorkoutSummary,
  GroupType, WorkoutStatus, SetType, WeightUnit, LoadModifier,
  GroupConfig,
} from "../types";
import { LocaleRef } from "../i18n/localeRef";
import { muscleName } from "../i18n/taxonomyNames";
import { likeContains, normalizeText } from "../i18n/normalize";

interface WorkoutRow {
  id: string; name: string; created_from: string | null;
  started_at: string; finished_at: string | null;
  status: string; notes: string;
}
interface GroupRow {
  id: string; workout_id: string; group_type: string;
  order_index: number; config: string;
}
interface EntryRow {
  id: string; group_id: string; exercise_id: string;
  order_index: number; notes: string;
}
interface SetRow {
  id: string; entry_id: string; order_index: number; set_type: string;
  weight: number; weight_unit: string; load_modifier: string;
  reps: number | null; duration_seconds: number | null;
  target_reps: number | null; rpe: number | null; rir: number | null;
  rest_seconds: number; completed: number; completed_at: string | null;
}

export class WorkoutRepository {
  constructor(private db: DatabaseAdapter, private localeRef: LocaleRef = new LocaleRef()) {}

  // -- Read ------------------------------------------------------------------

  async getById(id: string): Promise<Workout | null> {
    const row = await this.db.getFirstAsync<WorkoutRow>(
      "SELECT * FROM workouts WHERE id = ?", [id]
    );
    if (!row) return null;
    return this.hydrateWorkout(row);
  }

  async getAll(limit = 50, offset = 0): Promise<Workout[]> {
    const rows = await this.db.getAllAsync<WorkoutRow>(
      "SELECT * FROM workouts ORDER BY started_at DESC LIMIT ? OFFSET ?",
      [limit, offset]
    );
    return Promise.all(rows.map(r => this.hydrateWorkout(r)));
  }

  async getByStatus(status: WorkoutStatus): Promise<Workout[]> {
    const rows = await this.db.getAllAsync<WorkoutRow>(
      "SELECT * FROM workouts WHERE status = ? ORDER BY started_at DESC",
      [status]
    );
    return Promise.all(rows.map(r => this.hydrateWorkout(r)));
  }

  /**
   * Lightweight summaries for carousel — avoids full hydration.
   * Volume follows the given stats policy (warm-up exclusion, body weight).
   */
  async getSummaries(limit = 20, policy: StatsPolicy = DEFAULT_STATS_POLICY): Promise<WorkoutSummary[]> {
    const rows = await this.db.getAllAsync<WorkoutRow>(
      `SELECT * FROM workouts WHERE status = 'completed'
       ORDER BY started_at DESC LIMIT ?`,
      [limit]
    );

    const summaries: WorkoutSummary[] = [];
    for (const row of rows) {
      const locale = this.localeRef.current;
      const exerciseRows = await this.db.getAllAsync<{ name: string }>(`
        SELECT name FROM (
          SELECT COALESCE(t.name, e.name) AS name,
                 MIN(eg.order_index * 10000 + ee.order_index) AS pos
          FROM exercises e
          JOIN exercise_entries ee ON ee.exercise_id = e.id
          JOIN exercise_groups eg ON eg.id = ee.group_id
          LEFT JOIN exercise_texts t ON t.exercise_id = e.id AND t.locale = ?
          WHERE eg.workout_id = ?
          GROUP BY e.id
        ) ORDER BY pos
      `, [locale, row.id]);

      // Muscle ids → names in the current language (taxonomy dictionaries).
      const muscleRows = await this.db.getAllAsync<{ muscle_id: string }>(`
        SELECT DISTINCT em.muscle_id FROM exercise_muscles em
        JOIN exercise_entries ee ON ee.exercise_id = em.exercise_id
        JOIN exercise_groups eg ON eg.id = ee.group_id
        WHERE eg.workout_id = ? AND em.activation_type = 'primary'
      `, [row.id]);

      const volRow = await this.db.getFirstAsync<{ total_vol: number }>(`
        SELECT COALESCE(SUM(${volumeCaseSql(policy)}), 0) as total_vol
        FROM sets s
        JOIN exercise_entries ee ON ee.id = s.entry_id
        JOIN exercise_groups eg ON eg.id = ee.group_id
        WHERE eg.workout_id = ? AND s.completed = 1
        ${warmupFilterSql(policy)}
      `, [row.id]);

      const startMs = new Date(row.started_at).getTime();
      const endMs = row.finished_at ? new Date(row.finished_at).getTime() : startMs;
      const durationMinutes = Math.round((endMs - startMs) / 60000);

      summaries.push({
        id: row.id,
        name: row.name,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
        status: row.status as WorkoutStatus,
        durationMinutes,
        totalVolumeKg: volRow?.total_vol ?? 0,
        exerciseNames: exerciseRows.map(r => r.name),
        primaryMuscleNames: muscleRows.map(r => muscleName(r.muscle_id, locale)),
      });
    }

    return summaries;
  }

  /**
   * Search past completed workouts by workout name, exercise name, or muscle name.
   */
  async searchWorkouts(query: string, policy: StatsPolicy = DEFAULT_STATS_POLICY): Promise<WorkoutSummary[]> {
    // Workout names are the user's own text (plain LIKE); exercise names match
    // in the current language + English, accent-insensitively.
    const like = likeContains(normalizeText(query));
    const rows = await this.db.getAllAsync<WorkoutRow>(`
      SELECT DISTINCT w.* FROM workouts w
      LEFT JOIN exercise_groups eg ON eg.workout_id = w.id
      LEFT JOIN exercise_entries ee ON ee.group_id = eg.id
      LEFT JOIN exercises e ON e.id = ee.exercise_id
      LEFT JOIN exercise_texts t ON t.exercise_id = e.id AND t.locale = ?
      WHERE w.status = 'completed' AND (
        w.name LIKE ? OR
        e.search_key LIKE ? ESCAPE '\\' OR
        t.search_key LIKE ? ESCAPE '\\'
      )
      ORDER BY w.started_at DESC
    `, [this.localeRef.current, `%${query}%`, like, like]);

    // We can manually hydrate these rows into summaries reusing the logic above,
    // or call a dedicated private mapper if you refactor the internal loop. 
    // For this quick win, we will fetch the summaries directly using the IDs.
    if (rows.length === 0) return [];
    
    // Quick workaround: fetch standard summaries and filter (for large DBs, refactor the hydration loop)
    const allSummaries = await this.getSummaries(1000, policy);
    const matchedIds = new Set(rows.map(r => r.id));
    return allSummaries.filter(s => matchedIds.has(s.id));
  }

  async getInDateRange(from: string, to: string): Promise<Workout[]> {
    const rows = await this.db.getAllAsync<WorkoutRow>(
      `SELECT * FROM workouts
       WHERE started_at >= ? AND started_at <= ? AND status = 'completed'
       ORDER BY started_at`,
      [from, to]
    );
    return Promise.all(rows.map(r => this.hydrateWorkout(r)));
  }

  // -- Write -----------------------------------------------------------------

  async create(workout: {
    name: string;
    createdFrom?: string | null;
    notes?: string;
    exerciseGroups?: ExerciseGroup[];
  }): Promise<Workout> {
    const id = generateId();
    const now = new Date().toISOString();

    await this.db.runAsync(
      `INSERT INTO workouts (id, name, created_from, started_at, status, notes)
       VALUES (?, ?, ?, ?, 'in_progress', ?)`,
      [id, workout.name, workout.createdFrom ?? null, now, workout.notes ?? ""]
    );

    if (workout.exerciseGroups) {
      for (const group of workout.exerciseGroups) {
        await this.insertGroup(id, null, group);
      }
    }

    return (await this.getById(id))!;
  }

  async finish(id: string): Promise<Workout | null> {
    const now = new Date().toISOString();
    await this.db.runAsync(
      "UPDATE workouts SET status = 'completed', finished_at = ? WHERE id = ?",
      [now, id]
    );
    return this.getById(id);
  }

  async cancel(id: string): Promise<Workout | null> {
    const now = new Date().toISOString();
    await this.db.runAsync(
      "UPDATE workouts SET status = 'cancelled', finished_at = ? WHERE id = ?",
      [now, id]
    );
    return this.getById(id);
  }

  async updateNotes(id: string, notes: string): Promise<void> {
    await this.db.runAsync(
      "UPDATE workouts SET notes = ? WHERE id = ?", [notes, id]
    );
  }

  async updateName(id: string, name: string): Promise<void> {
    await this.db.runAsync(
      "UPDATE workouts SET name = ? WHERE id = ?", [name, id]
    );
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.runAsync(
      "DELETE FROM workouts WHERE id = ?", [id]
    );
    return result.changes > 0;
  }

  // -- Group operations ------------------------------------------------------

  async addGroup(workoutId: string, group: ExerciseGroup): Promise<string> {
    return this.insertGroup(workoutId, null, group);
  }

  async removeGroup(groupId: string): Promise<boolean> {
    const result = await this.db.runAsync(
      "DELETE FROM exercise_groups WHERE id = ?", [groupId]
    );
    return result.changes > 0;
  }

  async reorderGroups(workoutId: string, groupIds: string[]): Promise<void> {
    for (let i = 0; i < groupIds.length; i++) {
      await this.db.runAsync(
        "UPDATE exercise_groups SET order_index = ? WHERE id = ? AND workout_id = ?",
        [i + 1, groupIds[i], workoutId]
      );
    }
  }

  // -- Entry operations ------------------------------------------------------

  async addEntry(groupId: string, exerciseId: string, notes = ""): Promise<string> {
    const id = generateId();
    // Get next order
    const maxRow = await this.db.getFirstAsync<{ mx: number }>(
      "SELECT COALESCE(MAX(order_index), 0) as mx FROM exercise_entries WHERE group_id = ?",
      [groupId]
    );
    await this.db.runAsync(
      `INSERT INTO exercise_entries (id, group_id, exercise_id, order_index, notes)
       VALUES (?, ?, ?, ?, ?)`,
      [id, groupId, exerciseId, (maxRow?.mx ?? 0) + 1, notes]
    );
    return id;
  }

  async removeEntry(entryId: string): Promise<boolean> {
    const result = await this.db.runAsync(
      "DELETE FROM exercise_entries WHERE id = ?", [entryId]
    );
    return result.changes > 0;
  }

  async reorderEntries(groupId: string, entryIds: string[]): Promise<void> {
    for (let i = 0; i < entryIds.length; i++) {
      await this.db.runAsync(
        "UPDATE exercise_entries SET order_index = ? WHERE id = ? AND group_id = ?",
        [i + 1, entryIds[i], groupId]
      );
    }
  }

  // -- Set operations --------------------------------------------------------

  async addSet(entryId: string, set: WorkoutSetInput): Promise<string> {
    const id = set.id ?? generateId();
    // Order defaults to MAX+1 within the entry (same pattern as addEntry) —
    // callers passing an explicit order (imports, templates) are honored.
    let order = set.order;
    if (order === undefined) {
      const maxRow = await this.db.getFirstAsync<{ mx: number | null }>(
        "SELECT MAX(order_index) as mx FROM sets WHERE entry_id = ?", [entryId]
      );
      order = (maxRow?.mx ?? 0) + 1;
    }
    await this.db.runAsync(
      `INSERT INTO sets (id, entry_id, order_index, set_type, weight, weight_unit,
         load_modifier, reps, duration_seconds, target_reps, rpe, rir,
         rest_seconds, completed, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, entryId, order, set.setType, set.weight, set.weightUnit,
        set.loadModifier, set.reps, set.durationSeconds, set.targetReps,
        set.rpe, set.rir, set.restSeconds, set.completed ? 1 : 0,
        set.completedAt ?? null,
      ]
    );
    return id;
  }

  async updateSet(setId: string, updates: Partial<WorkoutSetInput>): Promise<void> {
    const fields: string[] = [];
    const params: unknown[] = [];

    const map: Record<string, string> = {
      order: "order_index", setType: "set_type", weight: "weight",
      weightUnit: "weight_unit", loadModifier: "load_modifier",
      reps: "reps", durationSeconds: "duration_seconds",
      targetReps: "target_reps", rpe: "rpe", rir: "rir",
      restSeconds: "rest_seconds",
    };

    for (const [key, col] of Object.entries(map)) {
      if ((updates as any)[key] !== undefined) {
        fields.push(`${col} = ?`);
        params.push((updates as any)[key]);
      }
    }
    if (updates.completed !== undefined) {
      fields.push("completed = ?");
      params.push(updates.completed ? 1 : 0);
    }
    if (updates.completedAt !== undefined) {
      fields.push("completed_at = ?");
      params.push(updates.completedAt);
    }

    if (fields.length === 0) return;
    params.push(setId);
    await this.db.runAsync(
      `UPDATE sets SET ${fields.join(", ")} WHERE id = ?`, params
    );
  }

  async completeSet(setId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db.runAsync(
      "UPDATE sets SET completed = 1, completed_at = ? WHERE id = ?",
      [now, setId]
    );
  }

  async removeSet(setId: string): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ entry_id: string }>(
      "SELECT entry_id FROM sets WHERE id = ?", [setId]
    );
    if (!row) return false;
    const result = await this.db.runAsync(
      "DELETE FROM sets WHERE id = ?", [setId]
    );
    if (result.changes > 0) {
      // Resequence the remaining sets so orders stay contiguous 1..N.
      const remaining = await this.db.getAllAsync<{ id: string }>(
        "SELECT id FROM sets WHERE entry_id = ? ORDER BY order_index, rowid",
        [row.entry_id]
      );
      await this.reorderSets(row.entry_id, remaining.map(r => r.id));
    }
    return result.changes > 0;
  }

  async reorderSets(entryId: string, setIds: string[]): Promise<void> {
    for (let i = 0; i < setIds.length; i++) {
      await this.db.runAsync(
        "UPDATE sets SET order_index = ? WHERE id = ? AND entry_id = ?",
        [i + 1, setIds[i], entryId]
      );
    }
  }

  // -- Hydration -------------------------------------------------------------

  /**
   * The sets of this exercise in the most recent COMPLETED workout that
   * contains it — used to pre-fill a newly added exercise ("latest record").
   * Returns [] if the exercise has never been trained.
   */
  async getLastEntrySets(exerciseId: string): Promise<WorkoutSet[]> {
    const entry = await this.db.getFirstAsync<{ id: string }>(
      `SELECT ee.id
       FROM exercise_entries ee
       JOIN exercise_groups eg ON eg.id = ee.group_id
       JOIN workouts w ON w.id = eg.workout_id
       WHERE ee.exercise_id = ? AND w.status = 'completed'
       ORDER BY w.started_at DESC, ee.order_index DESC
       LIMIT 1`,
      [exerciseId]
    );
    if (!entry) return [];
    const rows = await this.db.getAllAsync<SetRow>(
      "SELECT * FROM sets WHERE entry_id = ? ORDER BY order_index",
      [entry.id]
    );
    return rows.map(r => this.mapSet(r));
  }

  /** Update a workout's start/finish timestamps (session editing). */
  async updateTimes(id: string, startedAt: string, finishedAt: string | null): Promise<void> {
    await this.db.runAsync(
      "UPDATE workouts SET started_at = ?, finished_at = ? WHERE id = ?",
      [startedAt, finishedAt, id]
    );
  }

  /**
   * Highest effective set weight (per the stats policy) ever recorded for an
   * exercise across completed sets — the benchmark for PR detection.
   * `sinceIso` bounds the lookback window (null = all time);
   * `excludeSetId` keeps the set being evaluated out of its own benchmark.
   */
  async getMaxEffectiveWeight(
    exerciseId: string,
    policy: StatsPolicy,
    sinceIso: string | null,
    excludeSetId?: string,
  ): Promise<number> {
    const params: unknown[] = [exerciseId];
    let sinceFilter = "";
    if (sinceIso) {
      sinceFilter = "AND w.started_at >= ?";
      params.push(sinceIso);
    }
    let excludeFilter = "";
    if (excludeSetId) {
      excludeFilter = "AND s.id <> ?";
      params.push(excludeSetId);
    }
    const row = await this.db.getFirstAsync<{ mx: number | null }>(
      `SELECT MAX(${effectiveWeightCaseSql(policy)}) as mx
       FROM sets s
       JOIN exercise_entries ee ON ee.id = s.entry_id
       JOIN exercise_groups eg ON eg.id = ee.group_id
       JOIN workouts w ON w.id = eg.workout_id
       WHERE ee.exercise_id = ?
         AND s.completed = 1
         ${warmupFilterSql(policy)}
         ${sinceFilter}
         ${excludeFilter}`,
      params
    );
    return row?.mx ?? 0;
  }

  private async hydrateWorkout(row: WorkoutRow): Promise<Workout> {
    const groupRows = await this.db.getAllAsync<GroupRow>(
      "SELECT * FROM exercise_groups WHERE workout_id = ? ORDER BY order_index",
      [row.id]
    );

    const groups: ExerciseGroup[] = [];
    for (const gr of groupRows) {
      const entryRows = await this.db.getAllAsync<EntryRow>(
        "SELECT * FROM exercise_entries WHERE group_id = ? ORDER BY order_index",
        [gr.id]
      );

      const entries: ExerciseEntry[] = [];
      for (const er of entryRows) {
        const setRows = await this.db.getAllAsync<SetRow>(
          "SELECT * FROM sets WHERE entry_id = ? ORDER BY order_index",
          [er.id]
        );
        entries.push({
          id: er.id,
          exerciseId: er.exercise_id,
          order: er.order_index,
          notes: er.notes,
          sets: setRows.map(s => this.mapSet(s)),
        });
      }

      groups.push({
        id: gr.id,
        groupType: gr.group_type as GroupType,
        order: gr.order_index,
        config: JSON.parse(gr.config) as GroupConfig,
        entries,
      });
    }

    return {
      id: row.id,
      name: row.name,
      createdFrom: row.created_from,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      status: row.status as WorkoutStatus,
      notes: row.notes,
      exerciseGroups: groups,
    };
  }

  private async insertGroup(
    workoutId: string | null,
    templateId: string | null,
    group: ExerciseGroup,
  ): Promise<string> {
    const id = group.id || generateId();
    await this.db.runAsync(
      `INSERT INTO exercise_groups (id, workout_id, template_id, group_type, order_index, config)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, workoutId, templateId, group.groupType, group.order, JSON.stringify(group.config)]
    );

    for (const entry of group.entries) {
      const entryId = entry.id || generateId();
      await this.db.runAsync(
        `INSERT INTO exercise_entries (id, group_id, exercise_id, order_index, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [entryId, id, entry.exerciseId, entry.order, entry.notes]
      );
      for (const set of entry.sets) {
        await this.addSet(entryId, set);
      }
    }

    return id;
  }

  private mapSet(row: SetRow): WorkoutSet {
    return {
      id: row.id,
      order: row.order_index,
      setType: row.set_type as SetType,
      weight: row.weight,
      weightUnit: row.weight_unit as WeightUnit,
      loadModifier: row.load_modifier as LoadModifier,
      reps: row.reps,
      durationSeconds: row.duration_seconds,
      targetReps: row.target_reps,
      rpe: row.rpe,
      rir: row.rir,
      restSeconds: row.rest_seconds,
      completed: row.completed === 1,
      completedAt: row.completed_at,
    };
  }
}
