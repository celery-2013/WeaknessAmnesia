// ============================================================================
// Database connection — expo-sqlite adapter for mobile/web
// The same DatabaseAdapter interface used by sql.js on laptop.
// ============================================================================

import * as SQLite from "expo-sqlite";
import type { DatabaseAdapter } from "../types";

export class ExpoSqliteAdapter implements DatabaseAdapter {
  private db: SQLite.SQLiteDatabase;

  private constructor(db: SQLite.SQLiteDatabase) {
    this.db = db;
  }

  static async open(name: string = "workout-tracker.db"): Promise<ExpoSqliteAdapter> {
    const db = await SQLite.openDatabaseAsync(name);
    return new ExpoSqliteAdapter(db);
  }

  async execAsync(sql: string): Promise<void> {
    await this.db.execAsync(sql);
  }

  async runAsync(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const result = await this.db.runAsync(sql, params as any[]);
    return { changes: result.changes };
  }

  async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    return this.db.getFirstAsync<T>(sql, params as any[]);
  }

  async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.getAllAsync<T>(sql, params as any[]);
  }
}
