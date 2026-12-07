import { generateId } from "../utils/id";
import type {
  Workout, WorkoutTemplate, ExerciseGroup, ExerciseEntry, WorkoutSet,
  LoadModifier,
} from "../types";
import type { WorkoutRepository } from "../repositories/WorkoutRepository";
import type { TemplateRepository } from "../repositories/TemplateRepository";
import type { ExerciseRepository } from "../repositories/ExerciseRepository";
import type { SettingsRepository } from "../repositories/SettingsRepository";
import { effectiveWeight, type StatsPolicy } from "../domain/stats";
import type { PrLookback, WorkoutSetInput } from "../types";

export class WorkoutService {
  constructor(
    private workoutRepo: WorkoutRepository,
    private templateRepo: TemplateRepository,
    private exerciseRepo: ExerciseRepository,
    private settingsRepo: SettingsRepository,
  ) {}

  /** Resolve the stats policy from current settings (bodyweight + toggles). */
  private async statsPolicy(): Promise<StatsPolicy> {
    const s = await this.settingsRepo.getAll();
    return { ...s.stats, bodyweightKg: s.user.bodyweightKg };
  }

  private prLookbackToIso(lookback: PrLookback, sinceDate: string | null): string | null {
    const now = new Date();
    const monthsAgo = (m: number) => {
      const d = new Date(now); d.setMonth(d.getMonth() - m); return d.toISOString();
    };
    switch (lookback) {
      case "3m": return monthsAgo(3);
      case "6m": return monthsAgo(6);
      case "12m": return monthsAgo(12);
      case "since": return sinceDate;
      case "all": default: return null;
    }
  }

  /**
   * Sets to seed a freshly added exercise with, honoring prefill settings.
   * Returns the previous session's sets (uncompleted) when enabled and
   * available, otherwise a single blank working/assisted set.
   */
  async prefillSetsFor(exerciseId: string): Promise<WorkoutSetInput[]> {
    const [settings, exercise] = await Promise.all([
      this.settingsRepo.getAll(),
      this.exerciseRepo.getById(exerciseId),
    ]);
    const assisted = exercise?.isAssisted ?? false;
    const blank: WorkoutSetInput = {
      order: 1, setType: "working", weight: 0, weightUnit: "kg",
      loadModifier: assisted ? "assisted" : "total", reps: null,
      durationSeconds: null, targetReps: null, rpe: null, rir: null,
      restSeconds: 90, completed: false,
    };
    if (!settings.workoutPrefs.prefillLastSession) return [blank];

    const last = await this.workoutRepo.getLastEntrySets(exerciseId);
    if (last.length === 0) return [blank];
    return last.map((s, i) => ({
      order: i + 1,
      setType: s.setType,
      weight: s.weight,
      weightUnit: s.weightUnit,
      loadModifier: s.loadModifier,
      reps: s.reps,
      durationSeconds: s.durationSeconds,
      targetReps: s.targetReps ?? s.reps,
      rpe: null, rir: null,
      restSeconds: s.restSeconds,
      completed: false,
    }));
  }

  /**
   * Decide whether a just-completed set is a personal record for its exercise
   * (highest effective weight within the configured lookback window).
   * Compares against history EXCLUDING the set itself.
   */
  async checkPersonalRecord(
    exerciseId: string, set: { setType: string; loadModifier: WorkoutSetInput["loadModifier"]; weight: number }, setId: string,
  ): Promise<boolean> {
    if (set.setType === "warmup") return false;
    const settings = await this.settingsRepo.getAll();
    const policy = await this.statsPolicy();
    const since = this.prLookbackToIso(
      settings.workoutPrefs.prLookback, settings.workoutPrefs.prSinceDate
    );
    const current = effectiveWeight(
      { loadModifier: set.loadModifier, weight: set.weight }, policy
    );
    if (current <= 0) return false;
    const best = await this.workoutRepo.getMaxEffectiveWeight(
      exerciseId, policy, since, setId
    );
    return current > best;
  }

  /**
   * Start a new empty workout.
   */
  async startEmpty(name: string): Promise<Workout> {
    return this.workoutRepo.create({ name });
  }

  /**
   * Start a workout from a template.
   * Generates sets from set_defaults (empty weight, target reps pre-filled).
   */
  async startFromTemplate(templateId: string): Promise<Workout> {
    const template = await this.templateRepo.getById(templateId);
    if (!template) throw new Error(`Template ${templateId} not found`);

    // Assisted exercises start with the "assisted" load modifier by default.
    const exerciseIds = [...new Set(
      template.exerciseGroups.flatMap(tg => tg.entries.map(te => te.exerciseId))
    )];
    const exercises = await this.exerciseRepo.getByIds(exerciseIds);
    const assistedById = new Map(exercises.map(e => [e.id, e.isAssisted]));

    const groups: ExerciseGroup[] = template.exerciseGroups.map(tg => ({
      id: generateId(),
      groupType: tg.groupType,
      order: tg.order,
      config: tg.config,
      entries: tg.entries.map(te => {
        const loadModifier: LoadModifier =
          assistedById.get(te.exerciseId) ? "assisted" : "total";
        const sets: WorkoutSet[] = [];
        let order = 1;

        // Generate warmup sets
        for (let i = 0; i < te.setDefaults.warmupSets; i++) {
          sets.push({
            id: generateId(), order: order++, setType: "warmup",
            weight: 0, weightUnit: te.setDefaults.weightUnit,
            loadModifier, reps: null,
            durationSeconds: null, targetReps: te.setDefaults.targetReps,
            rpe: null, rir: null,
            restSeconds: te.setDefaults.restSeconds,
            completed: false, completedAt: null,
          });
        }

        // Generate working sets
        for (let i = 0; i < te.setDefaults.workingSets; i++) {
          sets.push({
            id: generateId(), order: order++, setType: "working",
            weight: 0, weightUnit: te.setDefaults.weightUnit,
            loadModifier, reps: null,
            durationSeconds: null, targetReps: te.setDefaults.targetReps,
            rpe: null, rir: null,
            restSeconds: te.setDefaults.restSeconds,
            completed: false, completedAt: null,
          });
        }

        return {
          id: generateId(),
          exerciseId: te.exerciseId,
          order: te.order,
          notes: te.notes,
          sets,
        };
      }),
    }));

    return this.workoutRepo.create({
      name: template.name,
      createdFrom: templateId,
      exerciseGroups: groups,
    });
  }

  /**
   * Clone a past workout — preserves structure and last-used weights
   * as starting suggestions. All sets reset to incomplete.
   */
  async cloneFromPast(workoutId: string, newName?: string): Promise<Workout> {
    const source = await this.workoutRepo.getById(workoutId);
    if (!source) throw new Error(`Workout ${workoutId} not found`);

    const groups: ExerciseGroup[] = source.exerciseGroups.map(g => ({
      id: generateId(),
      groupType: g.groupType,
      order: g.order,
      config: g.config,
      entries: g.entries.map(e => ({
        id: generateId(),
        exerciseId: e.exerciseId,
        order: e.order,
        notes: e.notes,
        sets: e.sets.map(s => ({
          ...s,
          id: generateId(),
          completed: false,
          completedAt: null,
          reps: null,        // clear actual reps (keep targetReps)
          rpe: null,
          rir: null,
          targetReps: s.targetReps ?? s.reps, // use previous reps as target
        })),
      })),
    }));

    return this.workoutRepo.create({
      name: newName ?? source.name,
      createdFrom: workoutId,
      exerciseGroups: groups,
    });
  }

  /**
   * Save a completed workout as a reusable template.
   */
  async saveAsTemplate(workoutId: string, templateName?: string): Promise<WorkoutTemplate> {
    const workout = await this.workoutRepo.getById(workoutId);
    if (!workout) throw new Error(`Workout ${workoutId} not found`);

    return this.templateRepo.create({
      name: templateName ?? workout.name,
      description: `Created from workout on ${workout.startedAt.split("T")[0]}`,
      exerciseGroups: workout.exerciseGroups.map(g => ({
        id: generateId(),
        groupType: g.groupType,
        order: g.order,
        config: g.config,
        entries: g.entries.map(e => {
          const workingSets = e.sets.filter(s => s.setType === "working");
          const warmupSets = e.sets.filter(s => s.setType === "warmup");
          const lastWorking = workingSets[workingSets.length - 1];
          return {
            id: generateId(),
            exerciseId: e.exerciseId,
            order: e.order,
            notes: e.notes,
            setDefaults: {
              warmupSets: warmupSets.length,
              workingSets: Math.max(workingSets.length, 1),
              targetReps: lastWorking?.targetReps ?? lastWorking?.reps ?? 10,
              restSeconds: lastWorking?.restSeconds ?? 90,
              weightUnit: lastWorking?.weightUnit ?? "kg",
            },
          };
        }),
      })),
    });
  }
}
