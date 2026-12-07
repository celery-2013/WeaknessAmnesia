// ============================================================================
// SeedService — fast, batched population of the exercise catalog from the
// prebuilt seed assets (see scripts/build-seed.ts).
//
// The catalog is versioned by content hash (`catalogVersion`, stored in
// schema_meta.catalog_version). On launch the app calls seedCatalogIfNeeded():
//   - same version → nothing to do
//   - different / missing → upsert every catalog exercise (is_user_created = 0)
//     with its muscles, similarity links and translations, all inside one
//     transaction. Workouts, templates, settings and user exercises are never
//     touched. Catalog exercises that disappeared from the seed are deleted,
//     or hidden if a workout/template still references them.
//
// Performance: ~658 catalog rows + ~1.6k muscle junctions + ~15k similarity
// rows + ~1.3k translation rows, as batched multi-row inserts in a single
// transaction. Embeddings (~1 MB of BLOBs) are seeded separately so the app
// can become interactive first.
// ============================================================================

import { base64ToBytes } from "../utils/base64";
import { insertMany, inTransaction, upsertMany } from "../db/batch";
import { buildSearchKey, normalizeText } from "../i18n/normalize";
import type { Locale } from "../i18n/locales";
import type { DatabaseAdapter, ExerciseType, Equipment } from "../types";

// -- Seed asset shapes (produced by scripts/build-seed.ts) --------------------

export interface ExerciseSeed {
  id: string;
  /** Canonical English text */
  name: string;
  type: ExerciseType;
  equipment: Equipment;
  instructions: string;
  notes: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  /** Aid-based exercise flag (see domain/assisted.ts); absent = false */
  isAssisted?: boolean;
  /** Kept for import matching only, never shown in search; absent = false */
  isHidden?: boolean;
  /** English search aliases */
  aliases?: string[];
  /** [similarExerciseId, similarity] tuples (embedding method) */
  similar: [string, number][];
}

export interface ExerciseSeedFile {
  version: number;
  /** Content hash of the whole catalog incl. text packs (build-seed) */
  catalogVersion: string;
  generatedAt: string;
  count: number;
  exercises: ExerciseSeed[];
}

export interface ExerciseText {
  name: string;
  instructions: string;
  notes: string;
  aliases?: string[];
}

/** assets/seed/exercises.text.<locale>.json */
export interface ExerciseTextPack {
  version: number;
  locale: Exclude<Locale, "en">;
  catalogVersion: string;
  /** exerciseId → translated text */
  texts: Record<string, ExerciseText>;
}

export interface EmbeddingSeedFile {
  version: number;
  model: string;
  dim: number;
  /** exerciseId → base64-encoded little-endian Float32 vector */
  vectors: Record<string, string>;
}

export interface CatalogSeedResult {
  seeded: boolean;
  catalogVersion: string;
  exercises: number;
  muscleLinks: number;
  similarLinks: number;
  translations: number;
  removed: number;
  hidden: number;
}

// -- Service ----------------------------------------------------------------------

export class SeedService {
  constructor(private db: DatabaseAdapter) {}

  async getCatalogVersion(): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      "SELECT value FROM schema_meta WHERE key = 'catalog_version'"
    );
    return row?.value ?? null;
  }

  /** True if the installed catalog matches the bundled one. */
  async isSeeded(seed?: Pick<ExerciseSeedFile, "catalogVersion">): Promise<boolean> {
    const v = await this.getCatalogVersion();
    return seed ? v === seed.catalogVersion : v !== null;
  }

  /** Seed or upgrade the catalog when the bundled catalogVersion differs. */
  async seedCatalogIfNeeded(
    seed: ExerciseSeedFile, packs: ExerciseTextPack[],
  ): Promise<CatalogSeedResult> {
    if (await this.isSeeded(seed)) {
      return { seeded: false, catalogVersion: seed.catalogVersion, exercises: 0,
        muscleLinks: 0, similarLinks: 0, translations: 0, removed: 0, hidden: 0 };
    }
    return this.seedCatalog(seed, packs);
  }

  /** Upsert the full catalog (idempotent). Prefer seedCatalogIfNeeded. */
  async seedCatalog(seed: ExerciseSeedFile, packs: ExerciseTextPack[]): Promise<CatalogSeedResult> {
    for (const p of packs) {
      if (p.catalogVersion !== seed.catalogVersion) {
        throw new Error(`Text pack ${p.locale} is from catalog ${p.catalogVersion}, ` +
          `base is ${seed.catalogVersion} — rerun npm run build-seed`);
      }
    }
    const now = new Date().toISOString();
    const seedIds = new Set(seed.exercises.map(e => e.id));
    const result: CatalogSeedResult = {
      seeded: true, catalogVersion: seed.catalogVersion, exercises: 0,
      muscleLinks: 0, similarLinks: 0, translations: 0, removed: 0, hidden: 0,
    };

    await inTransaction(this.db, async () => {
      // 1. Catalog rows that left the seed: delete if unused, else hide.
      const existing = await this.db.getAllAsync<{ id: string; used: number }>(
        `SELECT e.id, EXISTS (SELECT 1 FROM exercise_entries ee WHERE ee.exercise_id = e.id) AS used
         FROM exercises e WHERE e.is_user_created = 0`
      );
      for (const row of existing) {
        if (seedIds.has(row.id)) continue;
        if (row.used) {
          await this.db.runAsync("UPDATE exercises SET is_hidden = 1 WHERE id = ?", [row.id]);
          result.hidden++;
        } else {
          await this.db.runAsync("DELETE FROM exercises WHERE id = ?", [row.id]);
          result.removed++;
        }
      }

      // 2. Upsert catalog rows. Never overwrite a user exercise that happens
      //    to share an id with a new catalog entry.
      const userIds = new Set((await this.db.getAllAsync<{ id: string }>(
        "SELECT id FROM exercises WHERE is_user_created = 1"
      )).map(r => r.id));
      const catalog = seed.exercises.filter(e => !userIds.has(e.id));
      const catalogIds = catalog.map(e => e.id);

      await upsertMany(this.db, "exercises",
        ["id", "name", "type", "equipment", "instructions", "notes", "media_images",
         "is_user_created", "is_assisted", "is_hidden", "name_key", "search_key", "created_at"],
        catalog.map(e => [
          e.id, e.name, e.type, e.equipment, e.instructions ?? "", e.notes ?? "", "[]",
          0, e.isAssisted ? 1 : 0, e.isHidden ? 1 : 0,
          normalizeText(e.name), buildSearchKey(e.name, e.aliases), now,
        ]),
        ["id"],
        ["name", "type", "equipment", "instructions", "notes", "is_assisted",
         "is_hidden", "name_key", "search_key"],
        "exercises.is_user_created = 0",
      );
      result.exercises = catalog.length;

      // 3. Replace muscles, similarity links and translations of catalog rows.
      for (let i = 0; i < catalogIds.length; i += 500) {
        const c = catalogIds.slice(i, i + 500);
        const ph = c.map(() => "?").join(", ");
        await this.db.runAsync(`DELETE FROM exercise_muscles WHERE exercise_id IN (${ph})`, c);
        await this.db.runAsync(
          `DELETE FROM exercise_similars WHERE method = 'embedding' AND exercise_id IN (${ph})`, c);
        await this.db.runAsync(`DELETE FROM exercise_texts WHERE exercise_id IN (${ph})`, c);
      }

      const muscleRows: unknown[][] = [];
      const similarRows: unknown[][] = [];
      const known = new Set([...catalogIds, ...userIds]);
      for (const e of catalog) {
        for (const m of e.primaryMuscles) muscleRows.push([e.id, m, "primary"]);
        for (const m of e.secondaryMuscles) {
          if (!e.primaryMuscles.includes(m)) muscleRows.push([e.id, m, "secondary"]);
        }
        for (const [sid, sim] of e.similar) {
          if (known.has(sid)) similarRows.push([e.id, sid, "embedding", sim]);
        }
      }
      await insertMany(this.db, "exercise_muscles",
        ["exercise_id", "muscle_id", "activation_type"], muscleRows);
      await insertMany(this.db, "exercise_similars",
        ["exercise_id", "similar_exercise_id", "method", "similarity"], similarRows);
      result.muscleLinks = muscleRows.length;
      result.similarLinks = similarRows.length;

      const catalogSet = new Set(catalogIds);
      const textRows: unknown[][] = [];
      for (const p of packs) {
        for (const [id, t] of Object.entries(p.texts)) {
          if (!catalogSet.has(id)) continue;
          textRows.push([id, p.locale, t.name, t.instructions ?? "", t.notes ?? "",
            normalizeText(t.name), buildSearchKey(t.name, t.aliases)]);
        }
      }
      await insertMany(this.db, "exercise_texts",
        ["exercise_id", "locale", "name", "instructions", "notes", "name_key", "search_key"],
        textRows);
      result.translations = textRows.length;

      await this.db.runAsync(
        `INSERT INTO schema_meta (key, value) VALUES ('catalog_version', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [seed.catalogVersion]
      );
    });

    return result;
  }

  /**
   * Seed embedding BLOBs. Safe to run in the background after the app is
   * interactive. Only vectors for exercises that exist are inserted;
   * skips when every one of those is already present.
   */
  async seedEmbeddings(seed: EmbeddingSeedFile): Promise<number> {
    const present = new Set((await this.db.getAllAsync<{ id: string }>(
      "SELECT id FROM exercises"
    )).map(r => r.id));
    const ids = Object.keys(seed.vectors).filter(id => present.has(id));
    const existing = await this.db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM exercise_embeddings"
    );
    if ((existing?.cnt ?? 0) >= ids.length) return 0;

    const rows: unknown[][] = ids.map(id => [
      id, seed.model, seed.dim, base64ToBytes(seed.vectors[id]),
    ]);
    await inTransaction(this.db, async () => {
      await insertMany(this.db, "exercise_embeddings",
        ["exercise_id", "model", "dim", "vector"], rows);
    });
    return rows.length;
  }
}
