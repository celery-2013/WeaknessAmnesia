// ============================================================================
// Database connection — sql.js adapter for laptop testing
// On mobile, replace with expo-sqlite adapter (same interface).
// ============================================================================

import initSqlJs, { type Database as SqlJsDatabase } from "sql.js";
import { readFileSync, writeFileSync, existsSync } from "fs";
import type { DatabaseAdapter } from "../types";

export class SqlJsAdapter implements DatabaseAdapter {
  private db: SqlJsDatabase;
  private filePath: string | null;

  private constructor(db: SqlJsDatabase, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
  }

  /**
   * Open (or create) a database.
   * Pass a filePath to persist to disk, or null for in-memory.
   */
  static async open(filePath: string | null = null): Promise<SqlJsAdapter> {
    const SQL = await initSqlJs();
    let db: SqlJsDatabase;
    if (filePath && existsSync(filePath)) {
      const buffer = readFileSync(filePath);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }
    return new SqlJsAdapter(db, filePath);
  }

  /** Save current state to disk (call after mutations) */
  save(): void {
    if (this.filePath) {
      const data = this.db.export();
      writeFileSync(this.filePath, Buffer.from(data));
    }
  }

  async execAsync(sql: string): Promise<void> {
    this.db.run(sql);
  }

  async runAsync(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    this.db.run(sql, params as any[]);
    const changes = this.db.getRowsModified();
    return { changes };
  }

  async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as any[]);
    if (stmt.step()) {
      const row = stmt.getAsObject() as T;
      stmt.free();
      return row;
    }
    stmt.free();
    return null;
  }

  async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const results: T[] = [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params as any[]);
    while (stmt.step()) {
      results.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return results;
  }

  close(): void {
    this.save();
    this.db.close();
  }
}
