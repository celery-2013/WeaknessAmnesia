import { generateId } from "../utils/id";
import type {
  DatabaseAdapter, WorkoutTemplate, TemplateExerciseGroup,
  TemplateEntry, SetDefaults, GroupType, GroupConfig, TemplateSource, WeightUnit,
} from "../types";

interface TemplateRow {
  id: string; name: string; description: string; tags: string;
  created_at: string; updated_at: string; source_type: string;
  source_author: string | null; source_original_id: string | null;
  source_imported_at: string | null;
}
interface GroupRow {
  id: string; template_id: string; group_type: string;
  order_index: number; config: string;
}
interface EntryRow {
  id: string; group_id: string; exercise_id: string;
  order_index: number; notes: string;
}
interface SetDefaultsRow {
  entry_id: string; warmup_sets: number; working_sets: number;
  target_reps: number; rest_seconds: number; weight_unit: string;
}

export class TemplateRepository {
  constructor(private db: DatabaseAdapter) {}

  async getById(id: string): Promise<WorkoutTemplate | null> {
    const row = await this.db.getFirstAsync<TemplateRow>(
      "SELECT * FROM templates WHERE id = ?", [id]
    );
    if (!row) return null;
    return this.hydrate(row);
  }

  async getAll(): Promise<WorkoutTemplate[]> {
    const rows = await this.db.getAllAsync<TemplateRow>(
      "SELECT * FROM templates ORDER BY updated_at DESC"
    );
    return Promise.all(rows.map(r => this.hydrate(r)));
  }

  async create(template: {
    /** Keep an existing id (backup restore); generated when omitted. */
    id?: string;
    name: string;
    description?: string;
    tags?: string[];
    source?: TemplateSource;
    exerciseGroups?: TemplateExerciseGroup[];
    createdAt?: string;
  }): Promise<WorkoutTemplate> {
    const id = template.id ?? generateId();
    const now = new Date().toISOString();
    const createdAt = template.createdAt ?? now;
    const source = template.source ?? { type: "user" as const, author: null, originalId: null, importedAt: null };

    await this.db.runAsync(
      `INSERT INTO templates (id, name, description, tags, created_at, updated_at,
         source_type, source_author, source_original_id, source_imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, template.name, template.description ?? "",
        JSON.stringify(template.tags ?? []),
        createdAt, now, source.type, source.author,
        source.originalId, source.importedAt,
      ]
    );

    if (template.exerciseGroups) {
      for (const group of template.exerciseGroups) {
        await this.insertGroup(id, group);
      }
    }

    return (await this.getById(id))!;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.runAsync(
      "DELETE FROM templates WHERE id = ?", [id]
    );
    return result.changes > 0;
  }

  // -- Internals -------------------------------------------------------------

  private async insertGroup(templateId: string, group: TemplateExerciseGroup): Promise<void> {
    const gid = group.id || generateId();
    await this.db.runAsync(
      `INSERT INTO exercise_groups (id, workout_id, template_id, group_type, order_index, config)
       VALUES (?, NULL, ?, ?, ?, ?)`,
      [gid, templateId, group.groupType, group.order, JSON.stringify(group.config)]
    );

    for (const entry of group.entries) {
      const eid = entry.id || generateId();
      await this.db.runAsync(
        `INSERT INTO exercise_entries (id, group_id, exercise_id, order_index, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [eid, gid, entry.exerciseId, entry.order, entry.notes]
      );
      const sd = entry.setDefaults;
      await this.db.runAsync(
        `INSERT INTO set_defaults (entry_id, warmup_sets, working_sets, target_reps, rest_seconds, weight_unit)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [eid, sd.warmupSets, sd.workingSets, sd.targetReps, sd.restSeconds, sd.weightUnit]
      );
    }
  }

  private async hydrate(row: TemplateRow): Promise<WorkoutTemplate> {
    const groupRows = await this.db.getAllAsync<GroupRow>(
      "SELECT * FROM exercise_groups WHERE template_id = ? ORDER BY order_index",
      [row.id]
    );

    const groups: TemplateExerciseGroup[] = [];
    for (const gr of groupRows) {
      const entryRows = await this.db.getAllAsync<EntryRow>(
        "SELECT * FROM exercise_entries WHERE group_id = ? ORDER BY order_index",
        [gr.id]
      );
      const entries: TemplateEntry[] = [];
      for (const er of entryRows) {
        const sd = await this.db.getFirstAsync<SetDefaultsRow>(
          "SELECT * FROM set_defaults WHERE entry_id = ?", [er.id]
        );
        entries.push({
          id: er.id,
          exerciseId: er.exercise_id,
          order: er.order_index,
          notes: er.notes,
          setDefaults: sd ? {
            warmupSets: sd.warmup_sets,
            workingSets: sd.working_sets,
            targetReps: sd.target_reps,
            restSeconds: sd.rest_seconds,
            weightUnit: sd.weight_unit as WeightUnit,
          } : { warmupSets: 0, workingSets: 3, targetReps: 10, restSeconds: 90, weightUnit: "kg" },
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
      description: row.description,
      tags: JSON.parse(row.tags),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      source: {
        type: row.source_type as "user" | "imported",
        author: row.source_author,
        originalId: row.source_original_id,
        importedAt: row.source_imported_at,
      },
      exerciseGroups: groups,
    };
  }
}
