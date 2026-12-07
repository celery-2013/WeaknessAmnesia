// ============================================================================
// ImportService — imports shared content (ExportEnvelope: templates,
// exercises, full backups).
//
// NOTE: seeding the built-in exercise catalog is NOT done here anymore —
// that's SeedService, fed by the prebuilt assets from scripts/build-seed.ts.
// This service only handles user-facing imports.
// ============================================================================

import type { ExportEnvelope } from "../types";
import type { ExerciseRepository } from "../repositories/ExerciseRepository";
import type { TemplateRepository } from "../repositories/TemplateRepository";

export class ImportService {
  constructor(
    private exerciseRepo: ExerciseRepository,
    private templateRepo: TemplateRepository,
  ) {}

  /**
   * Import from an ExportEnvelope (shared template or full backup).
   */
  async importEnvelope(envelope: ExportEnvelope): Promise<{
    exercises: number; templates: number; workouts: number;
  }> {
    let exerciseCount = 0;
    let templateCount = 0;
    const workoutCount = 0;

    // Import exercises first (templates/workouts reference them)
    if (envelope.data.exercises) {
      for (const ex of envelope.data.exercises) {
        const existing = await this.exerciseRepo.getById(ex.id);
        if (!existing) {
          await this.exerciseRepo.create(ex);
          exerciseCount++;
        }
      }
    }

    // Import templates with new IDs
    if (envelope.data.templates) {
      for (const tmpl of envelope.data.templates) {
        await this.templateRepo.create({
          name: tmpl.name,
          description: tmpl.description,
          tags: tmpl.tags,
          source: {
            type: "imported",
            author: tmpl.source.author,
            originalId: tmpl.id,
            importedAt: new Date().toISOString(),
          },
          exerciseGroups: tmpl.exerciseGroups,
        });
        templateCount++;
      }
    }

    return { exercises: exerciseCount, templates: templateCount, workouts: workoutCount };
  }
}
