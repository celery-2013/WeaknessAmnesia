// ============================================================================
// Batched SQL helpers — shared by SeedService and importers.
// ============================================================================

import type { DatabaseAdapter } from "../types";

/** SQLite's default bound-variable limit is 999; stay safely under it. */
const MAX_VARS = 900;

export function chunkRows<T>(rows: T[], varsPerRow: number): T[][] {
  const rowsPerChunk = Math.max(1, Math.floor(MAX_VARS / varsPerRow));
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += rowsPerChunk) {
    out.push(rows.slice(i, i + rowsPerChunk));
  }
  return out;
}

export async function insertMany(
  db: DatabaseAdapter,
  table: string,
  columns: string[],
  rows: unknown[][],
  orIgnore = true,
): Promise<void> {
  if (rows.length === 0) return;
  const verb = orIgnore ? "INSERT OR IGNORE" : "INSERT";
  for (const batch of chunkRows(rows, columns.length)) {
    const valuesSql = batch
      .map(() => `(${columns.map(() => "?").join(", ")})`)
      .join(", ");
    await db.runAsync(
      `${verb} INTO ${table} (${columns.join(", ")}) VALUES ${valuesSql}`,
      batch.flat()
    );
  }
}

/**
 * Batched multi-row upsert:
 *   INSERT INTO t (...) VALUES (...),(...) ON CONFLICT(key) DO UPDATE SET col = excluded.col
 * `updateWhere` (optional) guards the update, e.g. "exercises.is_user_created = 0".
 */
export async function upsertMany(
  db: DatabaseAdapter,
  table: string,
  columns: string[],
  rows: unknown[][],
  conflictColumns: string[],
  updateColumns: string[],
  updateWhere?: string,
): Promise<void> {
  if (rows.length === 0) return;
  const set = updateColumns.map(c => `${c} = excluded.${c}`).join(", ");
  const where = updateWhere ? ` WHERE ${updateWhere}` : "";
  for (const batch of chunkRows(rows, columns.length)) {
    const valuesSql = batch
      .map(() => `(${columns.map(() => "?").join(", ")})`)
      .join(", ");
    await db.runAsync(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${valuesSql}
       ON CONFLICT(${conflictColumns.join(", ")}) DO UPDATE SET ${set}${where}`,
      batch.flat()
    );
  }
}

export async function inTransaction(
  db: DatabaseAdapter, fn: () => Promise<void>,
): Promise<void> {
  await db.runAsync("BEGIN");
  try {
    await fn();
    await db.runAsync("COMMIT");
  } catch (err) {
    try { await db.runAsync("ROLLBACK"); } catch { /* already failed */ }
    throw err;
  }
}
