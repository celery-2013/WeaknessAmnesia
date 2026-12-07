// ============================================================================
// StrengthLogImportService — imports training history from a StrengthLog
// CSV export ("Export your data" in StrengthLog → CSV file).
//
// Format (one row per set):
//   workout, start, end, exercise, weight, bodyweight, extraWeight,
//   assistingWeight, distanceKM, distanceM, reps, calories, time, warmup,
//   max, fail, checked, setComment, workoutComment, form, sleep, calories,
//   stress
//
// Mapping conventions:
//   - A session = unique (workout name, start). start/end are epoch ms.
//   - Each distinct exercise within a session → one 'standard' group with
//     one entry; sets keep CSV order.
//   - weight column present            → loadModifier 'total'
//   - bodyweight + assistingWeight > 0 → 'assisted' (weight = assist)
//   - bodyweight + extraWeight > 0     → 'added'    (weight = extra)
//   - bodyweight only                  → 'bodyweight' (weight = 0)
//   - time "HH:MM:SS" → durationSeconds; warmup → 'warmup'; fail → 'failure'
//   - checked (epoch ms) → completedAt; all imported sets are completed
//   - Unknown exercise names are created as user exercises (no muscle map —
//     you can edit them later) and reported back.
//   - Re-import is safe: sessions whose startedAt already exists are skipped.
// ============================================================================

import { generateId } from "../utils/id";
import { insertMany, inTransaction } from "../db/batch";
import { isAssistedExerciseName } from "../domain/assisted";
import type { DatabaseAdapter, SetType, LoadModifier } from "../types";
import type { ExerciseRepository } from "../repositories/ExerciseRepository";
import { translate } from "../i18n/translate";

export interface StrengthLogImportReport {
  sessionsImported: number;
  sessionsSkipped: number;   // already present (same start timestamp)
  setsImported: number;
  exercisesMatched: number;
  exercisesCreated: string[]; // names of catalog misses created as user exercises
  warnings: string[];
}

export { parseCsv } from "../utils/csv";
import { parseCsv } from "../utils/csv";

function parseHms(t: string): number | null {
  const m = t.match(/^(\d+):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
}

interface RawSetRow {
  workout: string; startMs: number; endMs: number;
  exercise: string;
  weight: number | null; bodyweight: number | null;
  extraWeight: number | null; assistingWeight: number | null;
  reps: number | null; durationSeconds: number | null;
  warmup: boolean; fail: boolean;
  checkedMs: number | null;
  setComment: string; workoutComment: string;
}

export class StrengthLogImportService {
  constructor(
    private db: DatabaseAdapter,
    private exerciseRepo: ExerciseRepository,
  ) {}

  async importCsv(csvText: string): Promise<StrengthLogImportReport> {
    const report: StrengthLogImportReport = {
      sessionsImported: 0, sessionsSkipped: 0, setsImported: 0,
      exercisesMatched: 0, exercisesCreated: [], warnings: [],
    };

    const rows = parseCsv(csvText);
    if (rows.length < 2) {
      report.warnings.push(translate(this.exerciseRepo.locale, "import.csvEmpty"));
      return report;
    }

    // Header → column index (first occurrence wins for duplicated headers)
    const header = rows[0].map(h => h.trim());
    const col: Record<string, number> = {};
    header.forEach((h, i) => { if (!(h in col)) col[h] = i; });
    for (const required of ["workout", "start", "end", "exercise"]) {
      if (!(required in col)) {
        report.warnings.push(translate(this.exerciseRepo.locale, "import.missingColumn", { column: required }));
        return report;
      }
    }
    const num = (r: string[], key: string): number | null => {
      const i = col[key];
      if (i === undefined) return null;
      const v = (r[i] ?? "").trim();
      if (v === "") return null;
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : null;
    };
    const str = (r: string[], key: string): string => {
      const i = col[key];
      return i === undefined ? "" : (r[i] ?? "").trim();
    };
    const bool = (r: string[], key: string): boolean => str(r, key) === "true";

    // Parse all set rows
    const sets: RawSetRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const startMs = num(r, "start");
      const endMs = num(r, "end");
      const exercise = str(r, "exercise");
      if (startMs === null || exercise === "") continue;
      sets.push({
        workout: str(r, "workout") || "Imported workout",
        startMs, endMs: endMs ?? startMs,
        exercise,
        weight: num(r, "weight"),
        bodyweight: num(r, "bodyweight"),
        extraWeight: num(r, "extraWeight"),
        assistingWeight: num(r, "assistingWeight"),
        reps: num(r, "reps"),
        durationSeconds: parseHms(str(r, "time")),
        warmup: bool(r, "warmup"),
        fail: bool(r, "fail"),
        checkedMs: num(r, "checked"),
        setComment: str(r, "setComment"),
        workoutComment: str(r, "workoutComment"),
      });
    }

    // Group into sessions by (name, start)
    const sessions = new Map<string, RawSetRow[]>();
    for (const s of sets) {
      const key = `${s.startMs}::${s.workout}`;
      const list = sessions.get(key) ?? [];
      list.push(s);
      sessions.set(key, list);
    }

    // Resolve exercise names → catalog ids (create user exercises for misses).
    // getByName matches in every language (English, es-419, pt-BR and user
    // names), so an export made with the phone in Spanish still resolves.
    const nameToId = new Map<string, string>();
    for (const s of sets) {
      if (nameToId.has(s.exercise)) continue;
      const existing = await this.exerciseRepo.getByName(s.exercise);
      if (existing) {
        nameToId.set(s.exercise, existing.id);
        report.exercisesMatched++;
      } else {
        const created = await this.exerciseRepo.create({
          name: s.exercise,
          type: "strength",
          equipment: "other",
          instructions: "",
          notes: translate(this.exerciseRepo.locale, "import.slNotes"),
          primaryMuscles: [],
          secondaryMuscles: [],
          media: { images: [], videoUrl: null },
          isUserCreated: true,
          isAssisted: isAssistedExerciseName(s.exercise),
        });
        nameToId.set(s.exercise, created.id);
        report.exercisesCreated.push(s.exercise);
      }
    }

    // Which sessions already exist? (dedupe by started_at)
    const startIsos = [...sessions.values()].map(
      list => new Date(list[0].startMs).toISOString()
    );
    const existingStarts = new Set<string>();
    for (const iso of startIsos) {
      const row = await this.db.getFirstAsync<{ id: string }>(
        "SELECT id FROM workouts WHERE started_at = ?", [iso]
      );
      if (row) existingStarts.add(iso);
    }

    // Build batched insert rows
    const workoutRows: unknown[][] = [];
    const groupRows: unknown[][] = [];
    const entryRows: unknown[][] = [];
    const setRows: unknown[][] = [];

    for (const list of sessions.values()) {
      const startIso = new Date(list[0].startMs).toISOString();
      if (existingStarts.has(startIso)) {
        report.sessionsSkipped++;
        continue;
      }
      const endIso = new Date(Math.max(...list.map(s => s.endMs))).toISOString();
      const workoutId = generateId();
      const workoutNotes = list.find(s => s.workoutComment)?.workoutComment ?? "";
      workoutRows.push([
        workoutId, list[0].workout, "strengthlog-import",
        startIso, endIso, "completed", workoutNotes,
      ]);
      report.sessionsImported++;

      // Exercises in order of first appearance
      const byExercise = new Map<string, RawSetRow[]>();
      for (const s of list) {
        const l = byExercise.get(s.exercise) ?? [];
        l.push(s);
        byExercise.set(s.exercise, l);
      }

      let groupOrder = 0;
      for (const [exerciseName, exSets] of byExercise) {
        groupOrder++;
        const groupId = generateId();
        const entryId = generateId();
        const entryNotes = exSets
          .map(s => s.setComment).filter(Boolean).join(" | ");
        groupRows.push([groupId, workoutId, null, "standard", groupOrder, "{}"]);
        entryRows.push([entryId, groupId, nameToId.get(exerciseName)!, 1, entryNotes]);

        exSets.forEach((s, idx) => {
          let loadModifier: LoadModifier = "total";
          let weight = 0;
          if (s.weight !== null) {
            loadModifier = "total"; weight = s.weight;
          } else if (s.bodyweight !== null) {
            if (s.assistingWeight !== null && s.assistingWeight > 0) {
              loadModifier = "assisted"; weight = s.assistingWeight;
            } else if (s.extraWeight !== null && s.extraWeight > 0) {
              loadModifier = "added"; weight = s.extraWeight;
            } else {
              loadModifier = "bodyweight"; weight = 0;
            }
          }
          const setType: SetType = s.warmup ? "warmup" : s.fail ? "failure" : "working";
          const completedAt = s.checkedMs !== null && s.checkedMs > 1e12
            ? new Date(s.checkedMs).toISOString()
            : startIso;
          setRows.push([
            generateId(), entryId, idx + 1, setType,
            weight, "kg", loadModifier,
            s.reps !== null ? Math.round(s.reps) : null,
            s.durationSeconds,
            null, null, null, 90, 1, completedAt,
          ]);
          report.setsImported++;
        });
      }
    }

    await inTransaction(this.db, async () => {
      await insertMany(this.db, "workouts",
        ["id", "name", "created_from", "started_at", "finished_at", "status", "notes"],
        workoutRows);
      await insertMany(this.db, "exercise_groups",
        ["id", "workout_id", "template_id", "group_type", "order_index", "config"],
        groupRows);
      await insertMany(this.db, "exercise_entries",
        ["id", "group_id", "exercise_id", "order_index", "notes"],
        entryRows);
      await insertMany(this.db, "sets",
        ["id", "entry_id", "order_index", "set_type", "weight", "weight_unit",
         "load_modifier", "reps", "duration_seconds", "target_reps", "rpe",
         "rir", "rest_seconds", "completed", "completed_at"],
        setRows);
    });

    return report;
  }
}
