// ============================================================================
// BackupRestoreService — restores this app's own exports into the database.
//
//   restoreJson(envelope)  full backup (or a multi-select "workouts" export):
//                          workouts with all their sets, templates, the user's
//                          own exercises and settings
//   restoreCsv(text)       the sets CSV (one row per set): workouts and sets,
//                          plus any exercise it needs that doesn't exist here
//   detectFormat(text)     tells a backup JSON, a sets CSV and a StrengthLog
//                          CSV apart, so the UI can offer one "Restore" button
//
// Rules (both formats):
//   - Only completed workouts are restored; in-progress ones are reported.
//   - Restoring twice is safe: a workout is skipped when its id, or its start
//     time, is already present (the latter also covers sessions that came in
//     through the StrengthLog import).
//   - Exercises resolve by id; then by name in any language; otherwise they
//     are created as user exercises keeping the original id. A catalog
//     exercise this version no longer ships (e.g. from an older backup) is
//     recreated as a user exercise only if something references it.
//   - Groups, entries and sets get fresh ids; workouts and templates keep
//     theirs so the duplicate check works on the next restore.
//   - Everything is written in one transaction per restore.
// ============================================================================

import { generateId } from "../utils/id";
import { parseCsv } from "../utils/csv";
import { insertMany, inTransaction } from "../db/batch";
import { EXERCISE_TYPES, EQUIPMENT, MUSCLES } from "../domain/taxonomy";
import { isLocale, type LocalePreference } from "../i18n/locales";
import { translate } from "../i18n/translate";
import type {
  DatabaseAdapter, Exercise, ExportEnvelope, Workout, ExerciseType, Equipment, SetType,
  LoadModifier, GroupType, UserProfile, RestTimerSettings, StatsSettings, WorkoutPrefs,
} from "../types";
import type { ExerciseRepository } from "../repositories/ExerciseRepository";
import type { TemplateRepository } from "../repositories/TemplateRepository";
import type { SettingsRepository } from "../repositories/SettingsRepository";

export interface RestoreReport {
  format: "json" | "csv";
  workoutsRestored: number;
  workoutsSkipped: number;      // already present (same id or start time)
  workoutsInProgress: number;   // not restored
  setsRestored: number;
  templatesRestored: number;
  templatesSkipped: number;
  exercisesCreated: string[];   // names
  settingsRestored: boolean;
  /** Language stored in the backup, if any — the UI applies it. */
  language: LocalePreference | null;
  warnings: string[];
}

export type FileFormat = "backup-json" | "sets-csv" | "strengthlog-csv" | "unknown";

const SETS_CSV_REQUIRED = [
  "workoutId", "workoutName", "startedAt", "groupOrder", "exerciseId",
  "exerciseName", "entryOrder", "setOrder", "setType", "weight", "reps",
] as const;

const SET_TYPES: SetType[] = ["working", "warmup", "drop", "failure", "backoff"];
const LOAD_MODIFIERS: LoadModifier[] = ["total", "added", "assisted", "bodyweight"];
const TYPE_IDS = new Set<string>(EXERCISE_TYPES.map(t => t.id));
const EQUIPMENT_IDS = new Set<string>(EQUIPMENT.map(e => e.id));
const MUSCLE_IDS = new Set<string>(MUSCLES.map(m => m.id));

/** A workout reduced to what we insert, independent of the source format. */
interface PlainWorkout {
  id: string;
  name: string;
  createdFrom: string | null;
  startedAt: string;
  finishedAt: string | null;
  notes: string;
  groups: {
    groupType: GroupType;
    config: Record<string, unknown>;
    entries: {
      exerciseId: string;
      notes: string;
      sets: {
        setType: SetType; weight: number; weightUnit: "kg" | "lb"; loadModifier: LoadModifier;
        reps: number | null; durationSeconds: number | null; targetReps: number | null;
        rpe: number | null; rir: number | null; restSeconds: number;
        completed: boolean; completedAt: string | null;
      }[];
    }[];
  }[];
}

export class BackupRestoreService {
  constructor(
    private db: DatabaseAdapter,
    private exerciseRepo: ExerciseRepository,
    private templateRepo: TemplateRepository,
    private settingsRepo: SettingsRepository,
  ) {}

  private t(key: Parameters<typeof translate>[1], params?: Record<string, string | number>) {
    return translate(this.exerciseRepo.locale, key, params);
  }

  /** Recognize what kind of file the user picked. */
  static detectFormat(text: string): FileFormat {
    const trimmed = text.replace(/^﻿/, "").trimStart();
    if (trimmed.startsWith("{")) {
      try {
        const env = JSON.parse(trimmed) as Partial<ExportEnvelope>;
        return env && typeof env === "object" && env.data && env.type ? "backup-json" : "unknown";
      } catch {
        return "unknown";
      }
    }
    const header = trimmed.slice(0, trimmed.search(/\r?\n|$/)).split(",").map(h => h.trim());
    if (SETS_CSV_REQUIRED.every(c => header.includes(c))) return "sets-csv";
    if (["workout", "start", "end", "exercise"].every(c => header.includes(c))) return "strengthlog-csv";
    return "unknown";
  }

  // -- JSON ----------------------------------------------------------------------

  async restoreJson(envelope: ExportEnvelope, opts: { settings?: boolean } = {}): Promise<RestoreReport> {
    const report = emptyReport("json");
    if (envelope.type !== "full_backup" && envelope.type !== "workouts") {
      report.warnings.push(this.t("restore.unsupported", { type: String(envelope.type) }));
      return report;
    }
    const defs = new Map((envelope.data.exercises ?? []).map(e => [e.id, e]));
    const workouts = envelope.data.workouts ?? [];
    const templates = envelope.data.templates ?? [];

    await inTransaction(this.db, async () => {
      const resolve = this.makeResolver(report);

      // The user's own exercises come back even when nothing uses them.
      for (const def of defs.values()) {
        if (def.isUserCreated) await resolve(def.id, def);
      }

      const plain: PlainWorkout[] = [];
      for (const w of dedupeById(workouts)) {
        if (w.status !== "completed") { report.workoutsInProgress++; continue; }
        plain.push(await this.plainFromWorkout(w, defs, resolve, report));
      }
      await this.insertWorkouts(plain, report);

      for (const tmpl of templates) {
        if (await this.templateRepo.getById(tmpl.id)) { report.templatesSkipped++; continue; }
        const groups = [];
        for (const g of tmpl.exerciseGroups) {
          const entries = [];
          for (const e of g.entries) {
            const id = await resolve(e.exerciseId, defs.get(e.exerciseId));
            if (id) entries.push({ ...e, id: "", exerciseId: id });
          }
          if (entries.length) groups.push({ ...g, id: "", entries });
        }
        await this.templateRepo.create({
          id: tmpl.id, name: tmpl.name, description: tmpl.description, tags: tmpl.tags,
          source: tmpl.source, exerciseGroups: groups, createdAt: tmpl.createdAt,
        });
        report.templatesRestored++;
      }

      if (opts.settings !== false && envelope.data.settings) {
        await this.restoreSettings(envelope.data.settings as unknown as Record<string, unknown>, report);
      }
    });
    return report;
  }

  // -- CSV -----------------------------------------------------------------------

  async restoreCsv(text: string): Promise<RestoreReport> {
    const report = emptyReport("csv");
    const rows = parseCsv(text.replace(/^﻿/, "")).filter(r => r.some(c => c.trim() !== ""));
    if (rows.length === 0) { report.warnings.push(this.t("import.csvEmpty")); return report; }

    const header = rows[0].map(h => h.trim());
    for (const col of SETS_CSV_REQUIRED) {
      if (!header.includes(col)) {
        report.warnings.push(this.t("restore.missingColumn", { column: col }));
        return report;
      }
    }
    const idx = Object.fromEntries(header.map((h, i) => [h, i]));
    const get = (r: string[], c: string) => (idx[c] !== undefined ? (r[idx[c]] ?? "").trim() : "");
    const num = (r: string[], c: string) => { const v = get(r, c); return v === "" ? null : Number(v); };

    // workoutId → its rows, in file order
    const byWorkout = new Map<string, string[][]>();
    for (const r of rows.slice(1)) {
      const id = get(r, "workoutId");
      if (!id) continue;
      if (!byWorkout.has(id)) byWorkout.set(id, []);
      byWorkout.get(id)!.push(r);
    }

    await inTransaction(this.db, async () => {
      const resolve = this.makeResolver(report);
      const plain: PlainWorkout[] = [];

      for (const [workoutId, wRows] of byWorkout) {
        const first = wRows[0];
        const groups = new Map<number, PlainWorkout["groups"][number] & { entryMap: Map<number, PlainWorkout["groups"][number]["entries"][number]> }>();
        const sorted = [...wRows].sort((a, b) =>
          (num(a, "groupOrder") ?? 0) - (num(b, "groupOrder") ?? 0) ||
          (num(a, "entryOrder") ?? 0) - (num(b, "entryOrder") ?? 0) ||
          (num(a, "setOrder") ?? 0) - (num(b, "setOrder") ?? 0));

        for (const r of sorted) {
          const gOrder = num(r, "groupOrder") ?? 1;
          if (!groups.has(gOrder)) {
            groups.set(gOrder, {
              groupType: (get(r, "groupType") || "standard") as GroupType,
              config: {}, entries: [], entryMap: new Map(),
            });
          }
          const g = groups.get(gOrder)!;
          const eOrder = num(r, "entryOrder") ?? 1;
          if (!g.entryMap.has(eOrder)) {
            const exId = await resolve(get(r, "exerciseId"), exerciseFromCsvRow(r, get));
            if (!exId) continue;
            const entry = { exerciseId: exId, notes: "", sets: [] as PlainWorkout["groups"][number]["entries"][number]["sets"] };
            g.entryMap.set(eOrder, entry);
            g.entries.push(entry);
          }
          const setType = get(r, "setType") as SetType;
          const lm = get(r, "loadModifier") as LoadModifier;
          g.entryMap.get(eOrder)!.sets.push({
            setType: SET_TYPES.includes(setType) ? setType : "working",
            weight: num(r, "weight") ?? 0,
            weightUnit: get(r, "weightUnit") === "lb" ? "lb" : "kg",
            loadModifier: LOAD_MODIFIERS.includes(lm) ? lm : "total",
            reps: intOrNull(num(r, "reps")),
            durationSeconds: intOrNull(num(r, "durationSeconds")),
            targetReps: intOrNull(num(r, "targetReps")),
            rpe: num(r, "rpe"),
            rir: intOrNull(num(r, "rir")),
            restSeconds: intOrNull(num(r, "restSeconds")) ?? 90,
            completed: get(r, "completed") === "true",
            completedAt: get(r, "completedAt") || null,
          });
        }

        plain.push({
          id: workoutId,
          name: get(first, "workoutName"),
          createdFrom: null,
          startedAt: get(first, "startedAt"),
          finishedAt: get(first, "finishedAt") || null,
          notes: "",
          groups: [...groups.values()].filter(g => g.entries.length > 0)
            .map(({ entryMap: _m, ...g }) => g),
        });
      }
      await this.insertWorkouts(plain, report);
    });
    return report;
  }

  // -- Internals -------------------------------------------------------------------

  /**
   * Returns a memoized resolver: backup exercise id (+ its definition, if the
   * file has one) → local exercise id, creating the exercise when needed.
   */
  private makeResolver(report: RestoreReport) {
    const memo = new Map<string, string | null>();
    return async (id: string, def?: Partial<Exercise>): Promise<string | null> => {
      if (memo.has(id)) return memo.get(id)!;
      let local: string | null = null;

      if (id && await this.exerciseRepo.getById(id)) {
        local = id;
      } else if (def?.name) {
        const byName = await this.exerciseRepo.getByName(def.name);
        // A user exercise only merges into another user exercise; a catalog
        // reference may land on any exercise of that name.
        if (byName && (!def.isUserCreated || byName.isUserCreated)) local = byName.id;
      }

      if (!local && def?.name) {
        const created = await this.exerciseRepo.create({
          id: id || undefined,
          name: def.name,
          type: TYPE_IDS.has(def.type ?? "") ? def.type as ExerciseType : "other",
          equipment: EQUIPMENT_IDS.has(def.equipment ?? "") ? def.equipment as Equipment : "other",
          instructions: def.instructions ?? "",
          notes: def.notes ?? "",
          primaryMuscles: (def.primaryMuscles ?? []).filter(m => MUSCLE_IDS.has(m)),
          secondaryMuscles: (def.secondaryMuscles ?? []).filter(m => MUSCLE_IDS.has(m)),
          media: def.media ?? { images: [], videoUrl: null },
          isUserCreated: true,
          isAssisted: !!def.isAssisted,
          derivedFromId: def.derivedFromId && await this.exerciseRepo.getById(def.derivedFromId)
            ? def.derivedFromId : null,
        });
        local = created.id;
        report.exercisesCreated.push(created.name);
      }

      if (!local) report.warnings.push(this.t("restore.missingExercise", { id }));
      memo.set(id, local);
      return local;
    };
  }

  private async plainFromWorkout(
    w: Workout,
    defs: Map<string, Exercise>,
    resolve: ReturnType<BackupRestoreService["makeResolver"]>,
    _report: RestoreReport,
  ): Promise<PlainWorkout> {
    const groups: PlainWorkout["groups"] = [];
    for (const g of [...w.exerciseGroups].sort((a, b) => a.order - b.order)) {
      const entries: PlainWorkout["groups"][number]["entries"] = [];
      for (const e of [...g.entries].sort((a, b) => a.order - b.order)) {
        const exId = await resolve(e.exerciseId, defs.get(e.exerciseId));
        if (!exId) continue;
        entries.push({
          exerciseId: exId,
          notes: e.notes ?? "",
          sets: [...e.sets].sort((a, b) => a.order - b.order).map(s => ({
            setType: SET_TYPES.includes(s.setType) ? s.setType : "working",
            weight: s.weight ?? 0,
            weightUnit: s.weightUnit === "lb" ? "lb" : "kg",
            loadModifier: LOAD_MODIFIERS.includes(s.loadModifier) ? s.loadModifier : "total",
            reps: s.reps, durationSeconds: s.durationSeconds, targetReps: s.targetReps,
            rpe: s.rpe, rir: s.rir, restSeconds: s.restSeconds ?? 90,
            completed: !!s.completed, completedAt: s.completedAt ?? null,
          })),
        });
      }
      if (entries.length) groups.push({ groupType: g.groupType, config: (g.config ?? {}) as Record<string, unknown>, entries });
    }
    return {
      id: w.id, name: w.name, createdFrom: w.createdFrom ?? null,
      startedAt: w.startedAt, finishedAt: w.finishedAt, notes: w.notes ?? "", groups,
    };
  }

  /** Skip duplicates, then insert everything with batched multi-row INSERTs. */
  private async insertWorkouts(workouts: PlainWorkout[], report: RestoreReport): Promise<void> {
    const existing = await this.db.getAllAsync<{ id: string; started_at: string }>(
      "SELECT id, started_at FROM workouts"
    );
    const ids = new Set(existing.map(r => r.id));
    const starts = new Set(existing.map(r => r.started_at));

    const workoutRows: unknown[][] = [];
    const groupRows: unknown[][] = [];
    const entryRows: unknown[][] = [];
    const setRows: unknown[][] = [];

    for (const w of workouts) {
      if (!w.startedAt || ids.has(w.id) || starts.has(w.startedAt)) { report.workoutsSkipped++; continue; }
      ids.add(w.id); starts.add(w.startedAt);
      workoutRows.push([w.id, w.name, w.createdFrom, w.startedAt, w.finishedAt ?? w.startedAt, "completed", w.notes]);
      w.groups.forEach((g, gi) => {
        const groupId = generateId();
        groupRows.push([groupId, w.id, null, g.groupType, gi + 1, JSON.stringify(g.config ?? {})]);
        g.entries.forEach((e, ei) => {
          const entryId = generateId();
          entryRows.push([entryId, groupId, e.exerciseId, ei + 1, e.notes]);
          e.sets.forEach((s, si) => {
            setRows.push([
              generateId(), entryId, si + 1, s.setType, s.weight, s.weightUnit, s.loadModifier,
              s.reps, s.durationSeconds, s.targetReps, s.rpe, s.rir, s.restSeconds,
              s.completed ? 1 : 0, s.completed ? (s.completedAt ?? w.startedAt) : null,
            ]);
            report.setsRestored++;
          });
        });
      });
      report.workoutsRestored++;
    }

    await insertMany(this.db, "workouts",
      ["id", "name", "created_from", "started_at", "finished_at", "status", "notes"], workoutRows);
    await insertMany(this.db, "exercise_groups",
      ["id", "workout_id", "template_id", "group_type", "order_index", "config"], groupRows);
    await insertMany(this.db, "exercise_entries",
      ["id", "group_id", "exercise_id", "order_index", "notes"], entryRows);
    await insertMany(this.db, "sets",
      ["id", "entry_id", "order_index", "set_type", "weight", "weight_unit", "load_modifier",
       "reps", "duration_seconds", "target_reps", "rpe", "rir", "rest_seconds",
       "completed", "completed_at"], setRows);
  }

  private async restoreSettings(s: Record<string, unknown>, report: RestoreReport): Promise<void> {
    const obj = (k: string) => (s[k] && typeof s[k] === "object" ? s[k] as Record<string, unknown> : null);
    if (obj("user")) await this.settingsRepo.updateUser(obj("user") as Partial<UserProfile>);
    if (obj("restTimer")) await this.settingsRepo.updateRestTimer(obj("restTimer") as Partial<RestTimerSettings>);
    if (obj("stats")) await this.settingsRepo.updateStats(obj("stats") as Partial<StatsSettings>);
    if (obj("workoutPrefs")) await this.settingsRepo.updateWorkoutPrefs(obj("workoutPrefs") as Partial<WorkoutPrefs>);
    if (obj("display")) await this.settingsRepo.set("display", obj("display")!);
    if (s.language === "auto" || isLocale(s.language)) {
      await this.settingsRepo.setLanguage(s.language as LocalePreference);
      report.language = s.language as LocalePreference;
    }
    report.settingsRestored = true;
  }
}

function emptyReport(format: "json" | "csv"): RestoreReport {
  return {
    format, workoutsRestored: 0, workoutsSkipped: 0, workoutsInProgress: 0, setsRestored: 0,
    templatesRestored: 0, templatesSkipped: 0, exercisesCreated: [], settingsRestored: false,
    language: null, warnings: [],
  };
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter(i => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

function intOrNull(n: number | null): number | null {
  return n === null || !Number.isFinite(n) ? null : Math.round(n);
}

/** What a sets-CSV row tells us about its exercise (used only if it must be created). */
function exerciseFromCsvRow(r: string[], get: (r: string[], c: string) => string): Partial<Exercise> {
  const list = (c: string) => get(r, c).split(";").map(x => x.trim()).filter(Boolean);
  return {
    name: get(r, "exerciseName"),
    type: get(r, "exerciseType") as ExerciseType,
    equipment: get(r, "exerciseEquipment") as Equipment,
    primaryMuscles: list("primaryMuscles"),
    secondaryMuscles: list("secondaryMuscles"),
    isUserCreated: true,
  };
}
