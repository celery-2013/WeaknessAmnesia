import { generateId } from "../utils/id";
import { deriveMuscleGroups } from "../domain/taxonomy";
import { buildSearchKey, likeContains, makeNameComparator, normalizeText } from "../i18n/normalize";
import { matchMuscleIds } from "../i18n/taxonomyNames";
import { INTL_TAG, type Locale } from "../i18n/locales";
import { LocaleRef } from "../i18n/localeRef";
import type {
  DatabaseAdapter, Exercise, ExerciseFilter, ExerciseType, Equipment,
} from "../types";

// ----------------------------------------------------------------------------
// Language model (see docs/i18n.md):
//   - exercises.name / instructions / notes = canonical English for catalog
//     rows, the user's own text for user-created rows.
//   - exercise_texts holds es-419 / pt-BR text for catalog rows.
//   - Reads overlay the current language: COALESCE(t.name, e.name).
//   - Search matches the current language + English (+ aliases), accent- and
//     case-insensitively, via the normalized search_key columns.
// ----------------------------------------------------------------------------

interface ExerciseRow {
  id: string; name: string; type: string; equipment: string;
  instructions: string; notes: string; media_images: string;
  media_video_url: string | null; is_user_created: number;
  is_assisted: number; is_hidden: number; derived_from: string | null; created_at: string;
  search_key: string;
  t_name: string | null; t_instructions: string | null; t_notes: string | null;
  t_search_key: string | null;
  usage_count?: number;
}

interface MuscleJunctionRow {
  exercise_id: string; muscle_id: string; activation_type: string;
}

/** Chunk an array (SQLite has a ~999 bound-variable limit per statement). */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function placeholders(n: number): string {
  return Array(n).fill("?").join(", ");
}

/** Options for reads that return display text. */
export interface ReadOptions {
  /** Override the current language; "en" returns canonical (language-neutral) text. */
  locale?: Locale;
}

const SELECT_LOCALIZED = `
  SELECT e.*, t.name AS t_name, t.instructions AS t_instructions,
         t.notes AS t_notes, t.search_key AS t_search_key
  FROM exercises e
  LEFT JOIN exercise_texts t ON t.exercise_id = e.id AND t.locale = ?`;

export class ExerciseRepository {
  constructor(private db: DatabaseAdapter, private localeRef: LocaleRef = new LocaleRef()) {}

  get locale(): Locale { return this.localeRef.current; }

  // -- Read ------------------------------------------------------------------

  async getById(id: string, opts: ReadOptions = {}): Promise<Exercise | null> {
    const loc = opts.locale ?? this.locale;
    const row = await this.db.getFirstAsync<ExerciseRow>(
      `${SELECT_LOCALIZED} WHERE e.id = ?`, [loc, id]
    );
    if (!row) return null;
    return (await this.hydrateMany([row]))[0];
  }

  /**
   * Find an exercise by name in ANY language (accent/case/punctuation-
   * insensitive): English catalog names, translated names, and user exercise
   * names. Used by imports (StrengthLog CSV, shared workouts), whose names may
   * come from a phone set to another language.
   * Preference: visible over hidden, English/user name over a translation.
   */
  async getByName(name: string, opts: ReadOptions = {}): Promise<Exercise | null> {
    const key = normalizeText(name);
    if (!key) return null;
    const row = await this.db.getFirstAsync<{ id: string }>(
      `SELECT id FROM (
         SELECT e.id, e.is_hidden, 0 AS via FROM exercises e WHERE e.name_key = ?
         UNION ALL
         SELECT e.id, e.is_hidden, 1 AS via FROM exercise_texts t
           JOIN exercises e ON e.id = t.exercise_id WHERE t.name_key = ?
       ) ORDER BY is_hidden, via LIMIT 1`,
      [key, key]
    );
    return row ? this.getById(row.id, opts) : null;
  }

  async getByIds(ids: string[], opts: ReadOptions = {}): Promise<Exercise[]> {
    if (ids.length === 0) return [];
    const loc = opts.locale ?? this.locale;
    const rows: ExerciseRow[] = [];
    for (const c of chunk(ids, 500)) {
      rows.push(...await this.db.getAllAsync<ExerciseRow>(
        `${SELECT_LOCALIZED} WHERE e.id IN (${placeholders(c.length)})`, [loc, ...c]
      ));
    }
    return this.hydrateMany(rows);
  }

  /** Every exercise (hidden included), sorted by display name. */
  async getAll(opts: ReadOptions = {}): Promise<Exercise[]> {
    const loc = opts.locale ?? this.locale;
    const rows = await this.db.getAllAsync<ExerciseRow>(SELECT_LOCALIZED, [loc]);
    const cmp = makeNameComparator(INTL_TAG[loc]);
    const out = await this.hydrateMany(rows);
    return out.sort((a, b) => cmp(a.name, b.name));
  }

  /**
   * Multi-criteria search. All filter fields are AND-combined; array values
   * are OR-combined within their criterion. Hidden exercises are excluded.
   *
   * Free-text `query`: split into words; EVERY word must match the name or an
   * alias (current language or English) OR a muscle / muscle-group name of
   * the exercise. "press pecho" → chest exercises with "press" in the name.
   */
  async search(filter: ExerciseFilter): Promise<Exercise[]> {
    const loc = this.locale;
    const conditions: string[] = ["e.is_hidden = 0"];
    const params: unknown[] = [loc];

    const tokens = normalizeText(filter.query).split(" ").filter(Boolean);
    for (const tok of tokens) {
      const like = likeContains(tok);
      const muscleIds = matchMuscleIds(tok, loc);
      const muscleSql = muscleIds.length
        ? ` OR EXISTS (SELECT 1 FROM exercise_muscles em
              WHERE em.exercise_id = e.id AND em.muscle_id IN (${placeholders(muscleIds.length)}))`
        : "";
      conditions.push(`(e.search_key LIKE ? ESCAPE '\\' OR t.search_key LIKE ? ESCAPE '\\'${muscleSql})`);
      params.push(like, like, ...muscleIds);
    }
    if (filter.types && filter.types.length > 0) {
      conditions.push(`e.type IN (${placeholders(filter.types.length)})`);
      params.push(...filter.types);
    }
    if (filter.equipment && filter.equipment.length > 0) {
      conditions.push(`e.equipment IN (${placeholders(filter.equipment.length)})`);
      params.push(...filter.equipment);
    }
    if (filter.muscleIds && filter.muscleIds.length > 0) {
      conditions.push(`EXISTS (
        SELECT 1 FROM exercise_muscles em
        WHERE em.exercise_id = e.id
          AND em.muscle_id IN (${placeholders(filter.muscleIds.length)})
      )`);
      params.push(...filter.muscleIds);
    }
    if (filter.primaryMuscleIds && filter.primaryMuscleIds.length > 0) {
      conditions.push(`EXISTS (
        SELECT 1 FROM exercise_muscles em
        WHERE em.exercise_id = e.id
          AND em.activation_type = 'primary'
          AND em.muscle_id IN (${placeholders(filter.primaryMuscleIds.length)})
      )`);
      params.push(...filter.primaryMuscleIds);
    }
    if (filter.muscleGroupIds && filter.muscleGroupIds.length > 0) {
      conditions.push(`EXISTS (
        SELECT 1 FROM exercise_muscles em
        JOIN muscles m ON m.id = em.muscle_id
        WHERE em.exercise_id = e.id
          AND em.activation_type = 'primary'
          AND m.muscle_group_id IN (${placeholders(filter.muscleGroupIds.length)})
      )`);
      params.push(...filter.muscleGroupIds);
    }
    if (filter.isUserCreated !== undefined) {
      conditions.push("e.is_user_created = ?");
      params.push(filter.isUserCreated ? 1 : 0);
    }

    const sort = filter.sort ?? "most_used";
    const usage = sort === "name"
      ? { select: ", 0 AS usage_count", join: "" }
      : {
          select: ", COALESCE(u.usage_count, 0) AS usage_count",
          join: `LEFT JOIN (
                   SELECT exercise_id, COUNT(*) AS usage_count
                   FROM exercise_entries GROUP BY exercise_id
                 ) u ON u.exercise_id = e.id`,
        };

    const rows = await this.db.getAllAsync<ExerciseRow>(
      `SELECT e.*, t.name AS t_name, t.instructions AS t_instructions,
              t.notes AS t_notes, t.search_key AS t_search_key ${usage.select}
       FROM exercises e
       LEFT JOIN exercise_texts t ON t.exercise_id = e.id AND t.locale = ?
       ${usage.join}
       WHERE ${conditions.join(" AND ")}`,
      params
    );

    // Ranking (ties within usage): 0 = matched in the current language,
    // 1 = matched in English, 2 = matched only through a muscle name.
    const rank = (r: ExerciseRow): number => {
      if (tokens.length === 0) return 0;
      const local = r.t_search_key ?? (loc === "en" ? r.search_key : "");
      if (tokens.every(tok => local.includes(tok))) return 0;
      const any = (tok: string) => r.search_key.includes(tok) || (r.t_search_key ?? "").includes(tok);
      return tokens.every(any) ? 1 : 2;
    };
    const cmpName = makeNameComparator(INTL_TAG[loc]);
    const decorated = rows.map(r => ({ r, rank: rank(r), name: r.t_name ?? r.name, use: r.usage_count ?? 0 }));
    decorated.sort((a, b) => {
      if (sort === "most_used" && a.use !== b.use) return b.use - a.use;
      if (sort === "least_used" && a.use !== b.use) return a.use - b.use;
      if (sort !== "name" && a.rank !== b.rank) return a.rank - b.rank;
      return cmpName(a.name, b.name);
    });
    return this.hydrateMany(decorated.map(d => d.r));
  }

  async count(): Promise<number> {
    const row = await this.db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM exercises"
    );
    return row?.cnt ?? 0;
  }

  // -- Write -----------------------------------------------------------------

  /**
   * Create an exercise. Its text is stored as given (no translations), so a
   * user exercise reads the same in every language.
   */
  async create(exercise: Omit<Exercise, "id" | "createdAt" | "muscleGroups" | "derivedFromId" | "isHidden"> & {
    id?: string; createdAt?: string; derivedFromId?: string | null; isHidden?: boolean;
  }): Promise<Exercise> {
    const id = exercise.id ?? generateId();
    const createdAt = exercise.createdAt ?? new Date().toISOString();

    await this.db.runAsync(
      `INSERT INTO exercises (id, name, type, equipment, instructions, notes,
         media_images, media_video_url, is_user_created, is_assisted, is_hidden,
         derived_from, name_key, search_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, exercise.name, exercise.type, exercise.equipment,
        exercise.instructions, exercise.notes,
        JSON.stringify(exercise.media.images),
        exercise.media.videoUrl,
        exercise.isUserCreated ? 1 : 0,
        exercise.isAssisted ? 1 : 0,
        exercise.isHidden ? 1 : 0,
        exercise.derivedFromId ?? null,
        normalizeText(exercise.name),
        buildSearchKey(exercise.name),
        createdAt,
      ]
    );
    await this.writeMuscleJunctions(id, exercise.primaryMuscles, exercise.secondaryMuscles);
    return (await this.getById(id))!;
  }

  /**
   * Update an exercise. Text fields are written ONLY when present in
   * `updates`, and merge against the stored (canonical) row — never against
   * the localized view — so toggling e.g. isAssisted on a catalog exercise
   * while the app is in Spanish can't copy Spanish text into the English
   * columns.
   */
  async update(
    id: string,
    updates: Partial<Omit<Exercise, "id" | "createdAt" | "muscleGroups">>
  ): Promise<Exercise | null> {
    const raw = await this.getById(id, { locale: "en" });
    if (!raw) return null;
    const merged = { ...raw, ...updates };
    const nameChanged = updates.name !== undefined && updates.name !== raw.name;

    await this.db.runAsync(
      `UPDATE exercises SET name = ?, type = ?, equipment = ?, instructions = ?,
         notes = ?, media_images = ?, media_video_url = ?, is_user_created = ?,
         is_assisted = ?, is_hidden = ?, derived_from = ?
         ${nameChanged ? ", name_key = ?, search_key = ?" : ""}
       WHERE id = ?`,
      [
        merged.name, merged.type, merged.equipment,
        merged.instructions, merged.notes,
        JSON.stringify(merged.media.images),
        merged.media.videoUrl,
        merged.isUserCreated ? 1 : 0,
        merged.isAssisted ? 1 : 0,
        merged.isHidden ? 1 : 0,
        merged.derivedFromId ?? null,
        ...(nameChanged ? [normalizeText(merged.name), buildSearchKey(merged.name)] : []),
        id,
      ]
    );

    if (updates.primaryMuscles || updates.secondaryMuscles) {
      await this.db.runAsync("DELETE FROM exercise_muscles WHERE exercise_id = ?", [id]);
      await this.writeMuscleJunctions(id, merged.primaryMuscles, merged.secondaryMuscles);
    }
    return this.getById(id);
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.runAsync("DELETE FROM exercises WHERE id = ?", [id]);
    return result.changes > 0;
  }

  // -- Internals ---------------------------------------------------------------

  private async writeMuscleJunctions(
    id: string, primary: string[], secondary: string[],
  ): Promise<void> {
    // Primary wins if a muscle appears in both lists.
    const rows: [string, string, string][] = [
      ...primary.map(m => [id, m, "primary"] as [string, string, string]),
      ...secondary
        .filter(m => !primary.includes(m))
        .map(m => [id, m, "secondary"] as [string, string, string]),
    ];
    if (rows.length === 0) return;
    await this.db.runAsync(
      `INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_id, activation_type)
       VALUES ${rows.map(() => "(?, ?, ?)").join(", ")}`,
      rows.flat()
    );
  }

  /**
   * Hydrate rows → domain objects with 2 queries total (no N+1):
   * one for the rows (already done by caller) and one batched junction fetch.
   * Display text comes from the translation when present (t_*), else the row.
   */
  private async hydrateMany(rows: ExerciseRow[]): Promise<Exercise[]> {
    if (rows.length === 0) return [];

    const ids = rows.map(r => r.id);
    const primaryMap = new Map<string, string[]>();
    const secondaryMap = new Map<string, string[]>();

    for (const c of chunk(ids, 500)) {
      const junctions = await this.db.getAllAsync<MuscleJunctionRow>(
        `SELECT exercise_id, muscle_id, activation_type FROM exercise_muscles
         WHERE exercise_id IN (${placeholders(c.length)})`, c
      );
      for (const j of junctions) {
        const map = j.activation_type === "primary" ? primaryMap : secondaryMap;
        const list = map.get(j.exercise_id) ?? [];
        list.push(j.muscle_id);
        map.set(j.exercise_id, list);
      }
    }

    return rows.map(row => {
      const primaryMuscles = primaryMap.get(row.id) ?? [];
      return {
        id: row.id,
        name: row.t_name ?? row.name,
        type: row.type as ExerciseType,
        equipment: row.equipment as Equipment,
        instructions: row.t_instructions ?? row.instructions,
        notes: row.t_notes ?? row.notes,
        primaryMuscles,
        secondaryMuscles: secondaryMap.get(row.id) ?? [],
        muscleGroups: deriveMuscleGroups(primaryMuscles),
        media: {
          images: JSON.parse(row.media_images),
          videoUrl: row.media_video_url ?? null,
        },
        isUserCreated: row.is_user_created === 1,
        isAssisted: row.is_assisted === 1,
        isHidden: row.is_hidden === 1,
        derivedFromId: row.derived_from ?? null,
        createdAt: row.created_at,
      };
    });
  }
}
