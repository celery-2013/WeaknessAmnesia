#!/usr/bin/env tsx
// ============================================================================
// Backup restore checks, run against the synthetic fixtures in fixtures/.
//   npm run test-restore
//
// For every fixture: JSON restore into an empty app, restore again (nothing
// new), CSV restore into another empty app (same totals), CSV after JSON
// (nothing new), and export → restore round trip. Then the edge-case and
// legacy expectations from fixtures/edge-cases/EXPECTED.md, and format
// detection including a StrengthLog CSV.
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { SqlJsAdapter } from "../src/db/connection";
import { createDataLayer, type DataLayer } from "../src/index";
import { BackupRestoreService } from "../src/services/BackupRestoreService";
import type { DatabaseAdapter, ExportEnvelope } from "../src/types";
import { loadSeedAssets } from "./lib/seedAssets";

let passed = 0, failed = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "✅" : "❌"} ${label}${ok ? "" : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
  ok ? passed++ : failed++;
}

const assets = loadSeedAssets();
async function freshApp(): Promise<{ db: DatabaseAdapter; dl: DataLayer }> {
  const db = await SqlJsAdapter.open(null);
  const dl = await createDataLayer(db);
  await dl.seedService.seedCatalogIfNeeded(assets.base, assets.packs);
  return { db, dl };
}

async function totals(db: DatabaseAdapter) {
  const one = async (sql: string) => ((await db.getFirstAsync<{ v: number }>(sql))?.v ?? 0);
  return {
    workouts: await one("SELECT COUNT(*) v FROM workouts"),
    sets: await one("SELECT COUNT(*) v FROM sets s JOIN exercise_entries e ON e.id = s.entry_id JOIN exercise_groups g ON g.id = e.group_id WHERE g.workout_id IS NOT NULL"),
    completedSets: await one("SELECT COUNT(*) v FROM sets s JOIN exercise_entries e ON e.id = s.entry_id JOIN exercise_groups g ON g.id = e.group_id WHERE g.workout_id IS NOT NULL AND s.completed = 1"),
    volume: Math.round(await one("SELECT SUM(s.weight * COALESCE(s.reps, 0)) v FROM sets s JOIN exercise_entries e ON e.id = s.entry_id JOIN exercise_groups g ON g.id = e.group_id WHERE g.workout_id IS NOT NULL")),
  };
}

function fileStats(env: ExportEnvelope) {
  const unique = [...new Map((env.data.workouts ?? []).map(w => [w.id, w])).values()];
  const done = unique.filter(w => w.status === "completed");
  return {
    completed: done.length,
    inProgress: unique.length - done.length,
    sets: done.reduce((n, w) => n + w.exerciseGroups.reduce((m, g) => m + g.entries.reduce((k, e) => k + e.sets.length, 0), 0), 0),
    templates: (env.data.templates ?? []).length,
  };
}

async function main() {
  const root = resolve("fixtures");
  const dirs = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();

  // ── Generic round trips ────────────────────────────────────────
  for (const name of dirs) {
    const jsonPath = join(root, name, "backup.json");
    const csvPath = join(root, name, "sets.csv");
    if (!existsSync(jsonPath)) continue;
    console.log(`\n── ${name}`);
    const jsonText = readFileSync(jsonPath, "utf-8");
    const env: ExportEnvelope = JSON.parse(jsonText);
    const f = fileStats(env);

    check("detects backup JSON", BackupRestoreService.detectFormat(jsonText), "backup-json");
    const A = await freshApp();
    const r1 = await A.dl.backupRestore.restoreJson(env);
    check("JSON: completed workouts restored", r1.workoutsRestored, f.completed);
    check("JSON: in-progress reported, not restored", r1.workoutsInProgress, f.inProgress);
    check("JSON: every set restored", r1.setsRestored, f.sets);
    check("JSON: templates restored", r1.templatesRestored, f.templates);
    check("JSON: user exercises recreated",
      r1.exercisesCreated.length, (env.data.exercises ?? []).filter(e => e.isUserCreated).length);
    check("JSON: no warnings", r1.warnings, []);
    const tA = await totals(A.db);

    const r2 = await A.dl.backupRestore.restoreJson(env);
    check("JSON again: nothing new", [r2.workoutsRestored, r2.setsRestored, r2.templatesRestored, r2.exercisesCreated.length],
      [0, 0, 0, 0]);

    // export → restore round trip
    const again = await A.dl.exportService.fullBackup();
    const C = await freshApp();
    await C.dl.backupRestore.restoreJson(again);
    check("export → restore keeps the same totals", await totals(C.db), tA);

    if (existsSync(csvPath)) {
      const csvText = readFileSync(csvPath, "utf-8");
      check("detects sets CSV", BackupRestoreService.detectFormat(csvText), "sets-csv");
      const B = await freshApp();
      const rc = await B.dl.backupRestore.restoreCsv(csvText);
      check("CSV: same workouts as JSON", rc.workoutsRestored, f.completed);
      check("CSV: same sets as JSON", rc.setsRestored, f.sets);
      check("CSV: no warnings", rc.warnings, []);
      check("CSV and JSON restores give identical totals", await totals(B.db), tA);
      const rAfter = await A.dl.backupRestore.restoreCsv(csvText);
      check("CSV after JSON: nothing new", [rAfter.workoutsRestored, rAfter.workoutsSkipped], [0, f.completed]);
    }
  }

  // ── Edge cases (fixtures/edge-cases/EXPECTED.md) ────────────────────────
  console.log("\n── edge-cases: details");
  {
    const env: ExportEnvelope = JSON.parse(readFileSync("fixtures/edge-cases/backup.json", "utf-8"));
    const { db, dl } = await freshApp();
    const r = await dl.backupRestore.restoreJson(env);
    check("counts", [r.workoutsRestored, r.setsRestored, r.exercisesCreated.length, r.templatesRestored, r.workoutsInProgress],
      [12, 65, 3, 2, 1]);
    check("language from backup is reported", r.language, "es-419");
    const s = await dl.settings.getAll();
    check("settings restored", [s.user.bodyweightKg, s.stats.countWarmupSets, s.stats.countBodyweightVolume, s.workoutPrefs.prLookback, s.restTimer.defaultWorkingSeconds, s.language],
      [68.5, true, false, "6m", 150, "es-419"]);
    const unchecked = await db.getFirstAsync<{ v: number }>("SELECT COUNT(*) v FROM sets WHERE completed = 0 AND completed_at IS NULL");
    check("unchecked sets stay unchecked", unchecked?.v, 3);
    const fork = (await dl.exercises.search({ query: "my version" })).find(e => e.isUserCreated);
    check("fork keeps derivedFromId", fork?.derivedFromId, "bench-press");
    check("hidden catalog exercise not duplicated", (await db.getFirstAsync<{ v: number }>(
      "SELECT COUNT(*) v FROM exercises WHERE id = 'running-deprecated-not-in-use'"))?.v, 1);
    const original = env.data.workouts!.find(w => w.notes.includes("\n"))!;
    const restored = await dl.workouts.getById(original.id);
    check("notes with quotes/comma/newline round-trip", restored?.notes, original.notes);
    const order = (w: typeof original) => w.exerciseGroups.map(g => [g.groupType, g.config, g.entries.map(e => [e.exerciseId, e.sets.map(x => [x.setType, x.weight, x.weightUnit, x.loadModifier, x.reps, x.durationSeconds, x.rpe, x.rir])])]);
    const all = env.data.workouts!.filter(w => w.status === "completed");
    let same = 0;
    for (const w of all) {
      const back = await dl.workouts.getById(w.id);
      if (back && JSON.stringify(order(back)) === JSON.stringify(order(w))) same++;
    }
    check("every workout round-trips exactly (order, types, decimals, lb, nulls, config)", same, all.length);
  }
  {
    const env: ExportEnvelope = JSON.parse(readFileSync("fixtures/edge-cases/legacy-backup.json", "utf-8"));
    const { db, dl } = await freshApp();
    const before = await dl.settings.getLanguage();
    const r = await dl.backupRestore.restoreJson(env);
    check("legacy: counts (duplicate id restored once)", [r.workoutsRestored, r.setsRestored, r.templatesRestored], [12, 67, 2]);
    check("legacy: retired exercise recreated as user exercise",
      (await dl.exercises.getById("retired-cable-crossover-low"))?.isUserCreated, true);
    check("legacy: unreferenced retired exercise ignored", await dl.exercises.getById("retired-unused-stretch"), null);
    check("legacy: 4 exercises added", r.exercisesCreated.length, 4);
    check("legacy: no language in file → language unchanged", [r.language, await dl.settings.getLanguage()], [null, before]);
    check("legacy: no catalog-flagged rows created", (await db.getFirstAsync<{ v: number }>(
      "SELECT COUNT(*) v FROM exercises WHERE is_user_created = 0"))?.v, assets.base.count);
  }

  // ── Other formats ─────────────────────────────────────────────
  console.log("\n── formats");
  const sl = readFileSync("fixtures/synthetic-program/strengthlog.csv", "utf-8");
  check("detects a StrengthLog CSV", BackupRestoreService.detectFormat(sl), "strengthlog-csv");
  {
    const { dl } = await freshApp();
    const r = await dl.strengthLogImport.importCsv(sl);
    check("StrengthLog fixture imports (es/pt names match)", [r.sessionsImported, r.exercisesCreated], [20, ["Banded Hip Thrust Hold"]]);
    const back = await dl.backupRestore.restoreCsv(dl.exportService.csvRowsToString(await dl.exportService.toCsvRows()));
    check("restoring our own CSV after a StrengthLog import adds nothing", back.workoutsRestored, 0);
  }
  check("rejects unrelated files", [
    BackupRestoreService.detectFormat("name,age\nx,1"),
    BackupRestoreService.detectFormat("{\"hello\": 1}"),
    BackupRestoreService.detectFormat("not json {"),
  ], ["unknown", "unknown", "unknown"]);
  {
    const { dl } = await freshApp();
    const r = await dl.backupRestore.restoreCsv("workoutId,workoutName\nx,y");
    check("CSV with missing columns explains which", r.warnings.length === 1 && r.warnings[0].includes("startedAt"), true);
  }

  console.log(failed === 0 ? `\n✅ ALL RESTORE CHECKS PASSED (${passed})` : `\n❌ ${failed} FAILED, ${passed} passed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(err => { console.error(err); process.exit(1); });
