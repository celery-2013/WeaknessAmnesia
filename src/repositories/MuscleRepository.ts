import type { DatabaseAdapter, Muscle, MuscleGroup } from "../types";
import { LocaleRef } from "../i18n/localeRef";
import { muscleName, muscleGroupName } from "../i18n/taxonomyNames";

/**
 * Read-only muscle taxonomy. Names are returned in the data layer's current
 * language (the SQL tables only hold English fallbacks).
 */
export class MuscleRepository {
  constructor(private db: DatabaseAdapter, private localeRef: LocaleRef = new LocaleRef()) {}

  private m(id: string) { return muscleName(id, this.localeRef.current); }
  private g(id: string) { return muscleGroupName(id, this.localeRef.current); }

  async getAllGroups(): Promise<MuscleGroup[]> {
    const groups = await this.db.getAllAsync<{
      id: string; name: string; region: string;
    }>("SELECT id, name, region FROM muscle_groups ORDER BY id");

    const muscles = await this.db.getAllAsync<{
      id: string; name: string; muscle_group_id: string;
    }>("SELECT id, name, muscle_group_id FROM muscles ORDER BY name");

    return groups.map(g => ({
      id: g.id,
      name: this.g(g.id),
      region: g.region as MuscleGroup["region"],
      muscles: muscles
        .filter(m => m.muscle_group_id === g.id)
        .map(m => ({ id: m.id, name: this.m(m.id), muscleGroupId: m.muscle_group_id })),
    }));
  }

  async getAllMuscles(): Promise<Muscle[]> {
    const rows = await this.db.getAllAsync<{
      id: string; name: string; muscle_group_id: string;
    }>("SELECT id, name, muscle_group_id FROM muscles ORDER BY name");
    return rows.map(r => ({ id: r.id, name: this.m(r.id), muscleGroupId: r.muscle_group_id }));
  }

  async getById(id: string): Promise<Muscle | null> {
    const row = await this.db.getFirstAsync<{
      id: string; name: string; muscle_group_id: string;
    }>("SELECT id, name, muscle_group_id FROM muscles WHERE id = ?", [id]);
    return row ? { id: row.id, name: this.m(row.id), muscleGroupId: row.muscle_group_id } : null;
  }

  async getGroupForMuscle(muscleId: string): Promise<MuscleGroup | null> {
    const row = await this.db.getFirstAsync<{
      id: string; name: string; region: string;
    }>(`SELECT mg.id, mg.name, mg.region FROM muscle_groups mg
        JOIN muscles m ON m.muscle_group_id = mg.id
        WHERE m.id = ?`, [muscleId]);
    if (!row) return null;
    const groups = await this.getAllGroups();
    return groups.find(g => g.id === row.id) ?? null;
  }
}
