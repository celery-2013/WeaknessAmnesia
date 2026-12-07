import type {
  ExportEnvelope, ExportType, CsvSetRow, Workout, Exercise,
} from "../types";
import type { ExerciseRepository } from "../repositories/ExerciseRepository";
import type { WorkoutRepository } from "../repositories/WorkoutRepository";
import type { TemplateRepository } from "../repositories/TemplateRepository";
import type { SettingsRepository } from "../repositories/SettingsRepository";
import type { MuscleRepository } from "../repositories/MuscleRepository";

/**
 * Backups and shared files are language-neutral: catalog exercises are
 * embedded with their canonical English text and resolved by id on import,
 * so the receiving phone shows them in its own language. (The CSV export is
 * for reading, so it uses the current language; exerciseId stays stable.)
 */
const CANONICAL = { locale: "en" } as const;

export class ExportService {
  constructor(
    private exerciseRepo: ExerciseRepository,
    private workoutRepo: WorkoutRepository,
    private templateRepo: TemplateRepository,
    private settingsRepo: SettingsRepository,
    private muscleRepo: MuscleRepository,
  ) {}

  /**
   * Full backup: settings, every workout and template, every user-created
   * exercise, and the catalog exercises those reference (plus the originals
   * of "my version" copies). The rest of the catalog ships with the app, so
   * it is not repeated in every backup.
   */
  async fullBackup(): Promise<ExportEnvelope> {
    const workouts = await this.workoutRepo.getAll(100000, 0);
    const templates = await this.templateRepo.getAll();
    const all = await this.exerciseRepo.getAll(CANONICAL);

    const needed = new Set<string>();
    for (const w of [...workouts, ...templates]) {
      for (const g of w.exerciseGroups) for (const e of g.entries) needed.add(e.exerciseId);
    }
    for (const ex of all) {
      if (ex.isUserCreated) {
        needed.add(ex.id);
        if (ex.derivedFromId) needed.add(ex.derivedFromId);
      }
    }

    return {
      exportVersion: 1,
      exportedAt: new Date().toISOString(),
      appName: "WorkoutTracker",
      type: "full_backup",
      data: {
        settings: await this.settingsRepo.getAll(),
        muscles: await this.muscleRepo.getAllGroups(),
        exercises: all.filter(ex => needed.has(ex.id)),
        workouts,
        templates,
      },
    };
  }

  /**
   * Export workouts in a date range.
   */
  async exportWorkouts(from: string, to: string): Promise<ExportEnvelope> {
    const workouts = await this.workoutRepo.getInDateRange(from, to);

    // Collect referenced exercises
    const exerciseIds = new Set<string>();
    for (const w of workouts) {
      for (const g of w.exerciseGroups) {
        for (const e of g.entries) {
          exerciseIds.add(e.exerciseId);
        }
      }
    }
    const exercises: Exercise[] = [];
    for (const id of exerciseIds) {
      const ex = await this.exerciseRepo.getById(id, CANONICAL);
      if (ex) exercises.push(ex);
    }

    return {
      exportVersion: 1,
      exportedAt: new Date().toISOString(),
      appName: "WorkoutTracker",
      type: "workouts",
      data: { workouts, exercises },
    };
  }

  /**
   * Export specific workouts by id (carousel multi-select). Embeds the full
   * definition of every referenced exercise — including muscle activations and
   * groups — so the recipient can recreate anything missing on import.
   */
  async exportWorkoutsByIds(workoutIds: string[]): Promise<ExportEnvelope> {
    const workouts: Workout[] = [];
    for (const id of workoutIds) {
      const w = await this.workoutRepo.getById(id);
      if (w) workouts.push(w);
    }
    const exerciseIds = new Set<string>();
    for (const w of workouts) {
      for (const g of w.exerciseGroups) {
        for (const e of g.entries) exerciseIds.add(e.exerciseId);
      }
    }
    const exercises: Exercise[] = [];
    for (const id of exerciseIds) {
      const ex = await this.exerciseRepo.getById(id, CANONICAL);
      if (ex) exercises.push(ex);
    }
    return {
      exportVersion: 1,
      exportedAt: new Date().toISOString(),
      appName: "WorkoutTracker",
      type: "workouts",
      data: { workouts, exercises },
    };
  }

  /**
   * Export a single template with its referenced exercises.
   */
  async exportTemplate(templateId: string): Promise<ExportEnvelope> {
    const template = await this.templateRepo.getById(templateId);
    if (!template) throw new Error(`Template ${templateId} not found`);

    const exerciseIds = new Set<string>();
    for (const g of template.exerciseGroups) {
      for (const e of g.entries) exerciseIds.add(e.exerciseId);
    }
    const exercises: Exercise[] = [];
    for (const id of exerciseIds) {
      const ex = await this.exerciseRepo.getById(id, CANONICAL);
      if (ex) exercises.push(ex);
    }

    return {
      exportVersion: 1,
      exportedAt: new Date().toISOString(),
      appName: "WorkoutTracker",
      type: "template",
      data: { templates: [template], exercises },
    };
  }

  /**
   * Flatten all workouts to CSV rows (one row per set).
   */
  async toCsvRows(from?: string, to?: string): Promise<CsvSetRow[]> {
    const workouts = from && to
      ? await this.workoutRepo.getInDateRange(from, to)
      : await this.workoutRepo.getAll(100000, 0);

    const rows: CsvSetRow[] = [];

    for (const w of workouts) {
      if (w.status !== "completed") continue;

      for (const g of w.exerciseGroups) {
        for (const entry of g.entries) {
          const exercise = await this.exerciseRepo.getById(entry.exerciseId);
          if (!exercise) continue;

          for (const s of entry.sets) {
            rows.push({
              workoutId: w.id,
              workoutName: w.name,
              date: w.startedAt.split("T")[0],
              startedAt: w.startedAt,
              finishedAt: w.finishedAt ?? "",
              groupType: g.groupType,
              groupOrder: g.order,
              exerciseId: exercise.id,
              exerciseName: exercise.name,
              exerciseType: exercise.type,
              exerciseEquipment: exercise.equipment,
              entryOrder: entry.order,
              setOrder: s.order,
              setType: s.setType,
              weight: s.weight,
              weightUnit: s.weightUnit,
              loadModifier: s.loadModifier,
              reps: s.reps,
              durationSeconds: s.durationSeconds,
              targetReps: s.targetReps,
              rpe: s.rpe,
              rir: s.rir,
              restSeconds: s.restSeconds,
              completed: s.completed,
              completedAt: s.completedAt,
              primaryMuscles: exercise.primaryMuscles.join(";"),
              secondaryMuscles: exercise.secondaryMuscles.join(";"),
            });
          }
        }
      }
    }

    return rows;
  }

  /**
   * Convert CSV rows to a CSV string.
   */
  csvRowsToString(rows: CsvSetRow[]): string {
    if (rows.length === 0) return "";
    const headers = Object.keys(rows[0]);
    const lines = [headers.join(",")];
    for (const row of rows) {
      const values = headers.map(h => {
        const v = (row as any)[h];
        if (v === null || v === undefined) return "";
        const str = String(v);
        return str.includes(",") || str.includes('"') || str.includes("\n")
          ? `"${str.replace(/"/g, '""')}"`
          : str;
      });
      lines.push(values.join(","));
    }
    return lines.join("\n");
  }
}
