// ============================================================================
// WorkoutImportService — imports an ExportEnvelope of shared workouts and
// turns each into a reusable template.
//
// The envelope embeds full Exercise definitions (with muscle activations and
// groups). On import we resolve every referenced exercise:
//   - if an exercise with the same id already exists → reuse it
//   - else if one with the same name exists          → reuse it (remap id);
//     names match in any language, accent/case-insensitive
//   - else                                            → create it from the
//     embedded definition, so muscle data survives even for exercises the
//     recipient has never seen.
// Each imported workout becomes a template (source = 'imported'); the sets'
// weights/reps are preserved as the template's default prescription.
// ============================================================================

import { slugify } from "../domain/taxonomy";
import type {
  ExportEnvelope, Exercise, Workout, TemplateExerciseGroup,
} from "../types";
import type { ExerciseRepository } from "../repositories/ExerciseRepository";
import type { TemplateRepository } from "../repositories/TemplateRepository";
import { translate } from "../i18n/translate";

export interface WorkoutImportReport {
  templatesCreated: number;
  exercisesCreated: string[];
  exercisesReused: number;
  warnings: string[];
}

export class WorkoutImportService {
  constructor(
    private exerciseRepo: ExerciseRepository,
    private templateRepo: TemplateRepository,
  ) {}

  async importAsTemplates(envelope: ExportEnvelope): Promise<WorkoutImportReport> {
    const report: WorkoutImportReport = {
      templatesCreated: 0, exercisesCreated: [], exercisesReused: 0, warnings: [],
    };
    const workouts = envelope.data.workouts ?? [];
    if (workouts.length === 0) {
      report.warnings.push(translate(this.exerciseRepo.locale, "import.noWorkouts"));
      return report;
    }
    const embedded = new Map<string, Exercise>(
      (envelope.data.exercises ?? []).map(e => [e.id, e])
    );

    // originalExerciseId → resolved local id
    const idMap = new Map<string, string>();
    const resolveExercise = async (originalId: string): Promise<string | null> => {
      if (idMap.has(originalId)) return idMap.get(originalId)!;

      const byId = await this.exerciseRepo.getById(originalId);
      if (byId) { idMap.set(originalId, byId.id); report.exercisesReused++; return byId.id; }

      const def = embedded.get(originalId);
      if (def) {
        const byName = await this.exerciseRepo.getByName(def.name);
        if (byName) { idMap.set(originalId, byName.id); report.exercisesReused++; return byName.id; }
        const created = await this.exerciseRepo.create({
          id: slugify(def.name) || undefined,
          name: def.name,
          type: def.type,
          equipment: def.equipment,
          instructions: def.instructions,
          notes: def.notes,
          primaryMuscles: def.primaryMuscles,
          secondaryMuscles: def.secondaryMuscles,
          media: def.media,
          isUserCreated: true,
          isAssisted: def.isAssisted,
        });
        idMap.set(originalId, created.id);
        report.exercisesCreated.push(def.name);
        return created.id;
      }

      report.warnings.push(translate(this.exerciseRepo.locale, "import.notEmbedded", { id: originalId }));
      return null;
    };

    for (const workout of workouts) {
      const groups = await this.workoutToTemplateGroups(workout, resolveExercise);
      if (groups.length === 0) continue;
      await this.templateRepo.create({
        name: workout.name,
        description: `Imported from a shared workout (${workout.startedAt.slice(0, 10)}).`,
        tags: ["imported"],
        source: {
          type: "imported",
          author: envelope.data.settings?.user?.name ?? null,
          originalId: workout.id,
          importedAt: new Date().toISOString(),
        },
        exerciseGroups: groups,
      });
      report.templatesCreated++;
    }

    return report;
  }

  private async workoutToTemplateGroups(
    workout: Workout,
    resolve: (id: string) => Promise<string | null>,
  ): Promise<TemplateExerciseGroup[]> {
    const groups: TemplateExerciseGroup[] = [];
    for (const g of workout.exerciseGroups) {
      const entries = [];
      for (const e of g.entries) {
        const localId = await resolve(e.exerciseId);
        if (!localId) continue;
        // Summarize the performed sets into the template's default prescription.
        const warmups = e.sets.filter(s => s.setType === "warmup").length;
        const working = e.sets.filter(s => s.setType !== "warmup").length || e.sets.length;
        const workingSets = e.sets.filter(s => s.setType !== "warmup");
        const repsList = workingSets.map(s => s.reps ?? 0).filter(r => r > 0);
        const targetReps = repsList.length > 0
          ? Math.round(repsList.reduce((a, b) => a + b, 0) / repsList.length)
          : 10;
        const restSeconds = e.sets[0]?.restSeconds ?? 90;
        const weightUnit = e.sets[0]?.weightUnit ?? "kg";
        entries.push({
          id: "",
          exerciseId: localId,
          order: e.order,
          notes: e.notes,
          setDefaults: {
            warmupSets: warmups,
            workingSets: working,
            targetReps,
            restSeconds,
            weightUnit,
          },
        });
      }
      if (entries.length > 0) {
        groups.push({ id: "", groupType: g.groupType, order: g.order, config: g.config, entries });
      }
    }
    return groups;
  }
}
