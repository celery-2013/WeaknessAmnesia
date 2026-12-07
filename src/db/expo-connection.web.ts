// ============================================================================
// Database connection — sql.js adapter for WEB only
// Metro resolves this file on web; expo-connection.native.ts on Android/iOS.
// Uses localStorage for persistence (good enough for dev/testing on web).
// ============================================================================

import initSqlJs, { type Database as SqlJsDatabase } from "sql.js";
import type { DatabaseAdapter } from "../types";

const WASM_URL = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.12.0/sql-wasm.wasm";

export class ExpoSqliteAdapter implements DatabaseAdapter {
  private db: SqlJsDatabase;
  private dbName: string;

  private constructor(db: SqlJsDatabase, dbName: string) {
    this.db = db;
    this.dbName = dbName;
  }

  static async open(name: string = "workout-tracker.db"): Promise<ExpoSqliteAdapter> {
    const SQL = await initSqlJs({
      locateFile: () => WASM_URL,
    });

    let db: SqlJsDatabase;
    try {
      const saved = localStorage.getItem(`sqljs_${name}`);
      if (saved) {
        const binary = atob(saved);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        db = new SQL.Database(bytes);
        console.log(`[Web DB] Restored "${name}" from localStorage`);
      } else {
        db = new SQL.Database();
        console.log(`[Web DB] Created new "${name}"`);
      }
    } catch {
      db = new SQL.Database();
      console.log(`[Web DB] Created fresh "${name}" (localStorage unavailable)`);
    }

    return new ExpoSqliteAdapter(db, name);
  }

  /**
   * sql.js's export() closes and reopens the database, which silently ends an
   * open transaction — so a persist() between BEGIN and COMMIT made the COMMIT
   * fail ("cannot commit - no transaction is active"). Track transactions and
   * persist once when they end instead.
   */
  private inTransaction = false;

  private trackTransaction(sql: string): void {
    const verb = sql.trim().split(/\s+/)[0]?.toUpperCase();
    if (verb === "BEGIN") this.inTransaction = true;
    else if (verb === "COMMIT" || verb === "END" || verb === "ROLLBACK") this.inTransaction = false;
  }

  private persist(): void {
    if (this.inTransaction) return;
    try {
      const data = this.db.export();
      // Convert Uint8Array to base64 string
      let binary = "";
      for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
      localStorage.setItem(`sqljs_${this.dbName}`, btoa(binary));
    } catch (e) {
      // localStorage full or unavailable — data stays in memory only
      console.warn("[Web DB] Persist failed:", e);
    }
  }

  async execAsync(sql: string): Promise<void> {
    this.trackTransaction(sql);
    this.db.run(sql);
    this.persist();
  }

  async runAsync(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    this.trackTransaction(sql);
    this.db.run(sql, params as any[]);
    const changes = this.db.getRowsModified();
    this.persist();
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
}
