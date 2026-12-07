// ============================================================================
// SimilarityRepository — exercise↔exercise similarity and embeddings.
//
// Similarity rows are keyed by (exercise, similar, method) so multiple
// similarity systems coexist:
//   - 'embedding':          precomputed cosine similarity from the dataset's
//                           384-dim sentence embeddings (seeded at install)
//   - 'muscle_activation':  planned — similarity computed on-device purely
//                           from primary/secondary muscle overlap. Write the
//                           results with replaceSimilars(..., 'muscle_activation')
//                           and everything downstream (getSimilar, UI) works
//                           unchanged.
// ============================================================================

import type {
  DatabaseAdapter, SimilarExercise, SimilarityMethod, ExerciseEmbedding,
} from "../types";
import { LocaleRef } from "../i18n/localeRef";

export interface GetSimilarOptions {
  method?: SimilarityMethod;
  limit?: number;
  minSimilarity?: number;
}

export class SimilarityRepository {
  constructor(private db: DatabaseAdapter, private localeRef: LocaleRef = new LocaleRef()) {}

  // -- Similarity ----------------------------------------------------------------

  async getSimilar(
    exerciseId: string,
    opts: GetSimilarOptions = {},
  ): Promise<SimilarExercise[]> {
    const { method = "embedding", limit = 10, minSimilarity = 0 } = opts;
    const rows = await this.db.getAllAsync<{
      similar_exercise_id: string; name: string; similarity: number; method: string;
    }>(
      `SELECT s.similar_exercise_id, COALESCE(t.name, e.name) AS name, s.similarity, s.method
       FROM exercise_similars s
       JOIN exercises e ON e.id = s.similar_exercise_id
       LEFT JOIN exercise_texts t ON t.exercise_id = e.id AND t.locale = ?
       WHERE s.exercise_id = ? AND s.method = ? AND s.similarity >= ? AND e.is_hidden = 0
       ORDER BY s.similarity DESC
       LIMIT ?`,
      [this.localeRef.current, exerciseId, method, minSimilarity, limit]
    );
    return rows.map(r => ({
      exerciseId: r.similar_exercise_id,
      name: r.name,
      similarity: r.similarity,
      method: r.method as SimilarityMethod,
    }));
  }

  /** Replace all similarity rows for one exercise under a given method. */
  async replaceSimilars(
    exerciseId: string,
    method: SimilarityMethod,
    entries: { exerciseId: string; similarity: number }[],
  ): Promise<void> {
    await this.db.runAsync(
      "DELETE FROM exercise_similars WHERE exercise_id = ? AND method = ?",
      [exerciseId, method]
    );
    if (entries.length === 0) return;
    await this.db.runAsync(
      `INSERT OR IGNORE INTO exercise_similars
         (exercise_id, similar_exercise_id, method, similarity)
       VALUES ${entries.map(() => "(?, ?, ?, ?)").join(", ")}`,
      entries.flatMap(e => [exerciseId, e.exerciseId, method, e.similarity])
    );
  }

  async countSimilars(method?: SimilarityMethod): Promise<number> {
    const row = method
      ? await this.db.getFirstAsync<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM exercise_similars WHERE method = ?", [method])
      : await this.db.getFirstAsync<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM exercise_similars");
    return row?.cnt ?? 0;
  }

  // -- Embeddings ---------------------------------------------------------------

  async getEmbedding(exerciseId: string): Promise<ExerciseEmbedding | null> {
    const row = await this.db.getFirstAsync<{
      exercise_id: string; model: string; dim: number; vector: Uint8Array;
    }>(
      "SELECT * FROM exercise_embeddings WHERE exercise_id = ?", [exerciseId]
    );
    if (!row) return null;
    const bytes = row.vector instanceof Uint8Array
      ? row.vector
      : new Uint8Array(row.vector as ArrayBufferLike);
    return {
      exerciseId: row.exercise_id,
      model: row.model,
      dim: row.dim,
      vector: new Float32Array(bytes.buffer, bytes.byteOffset, row.dim),
    };
  }

  async setEmbedding(
    exerciseId: string, model: string, vector: Float32Array,
  ): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO exercise_embeddings (exercise_id, model, dim, vector)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(exercise_id) DO UPDATE SET
         model = excluded.model, dim = excluded.dim, vector = excluded.vector`,
      [exerciseId, model, vector.length,
       new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength)]
    );
  }

  async countEmbeddings(): Promise<number> {
    const row = await this.db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM exercise_embeddings"
    );
    return row?.cnt ?? 0;
  }
}
