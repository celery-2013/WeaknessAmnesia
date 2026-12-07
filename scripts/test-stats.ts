#!/usr/bin/env tsx
// ============================================================================
// Statistics and set-handling checks:
//   1. Set ordering: auto MAX+1 on add, resequence after delete (no repeats)
//   2. Exercise.isAssisted round-trip + seed flow
//   3. Stats settings defaults and persistence
//   4. Volume semantics per load modifier under each stats policy, with
//      SQL (summaries/heatmap/volume-over-time) vs TS-helper parity
//   5. Assisted max(bw − w, 0) guard
//   6. startFromTemplate defaults to "assisted" for assisted exercises
//   7. Destructive schema rebuild from an old version
//
// Usage: npx tsx scripts/test-stats.ts   (in-memory DBs, touches no files)
// ============================================================================

import { SqlJsAdapter } from "../src/db/connection";
import { createDataLayer, type DataLayer } from "../src/index";
import { initializeDatabase, SCHEMA_VERSION } from "../src/db/schema";
import {
  setCounts, setVolume, effectiveWeight, type StatsPolicy,
} from "../src/domain/stats";
import type { WorkoutSetInput } from "../src/types";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    `${ok ? "✅" : "❌"} ${name}` +
    (ok ? "" : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  );
}

function mkSet(over: Partial<WorkoutSetInput> = {}): WorkoutSetInput {
  return {
    setType: "working", weight: 10, weightUnit: "kg", loadModifier: "total",
    reps: 10, durationSeconds: null, targetReps: null, rpe: null, rir: null,
    restSeconds: 90, completed: false, ...over,
  };
}

const POLICY_A: StatsPolicy = { countWarmupSets: false, countBodyweightVolume: true, bodyweightKg: 70 };
const POLICY_B: StatsPolicy = { countWarmupSets: true, countBodyweightVolume: true, bodyweightKg: 70 };
const POLICY_C: StatsPolicy = { countWarmupSets: false, countBodyweightVolume: false, bodyweightKg: 70 };

function mkExercise(dl: DataLayer, name: string, isAssisted: boolean) {
  return dl.exercises.create({
    name, type: "strength", equipment: "barbells", instructions: "", notes: "",
    primaryMuscles: ["chest"], secondaryMuscles: [],
    media: { images: [], videoUrl: null }, isUserCreated: true, isAssisted,
  });
}

async function ordersOf(dl: DataLayer, workoutId: string): Promise<number[]> {
  const w = await dl.workouts.getById(workoutId);
  return w!.exerciseGroups[0].entries[0].sets.map(s => s.order);
}

async function main() {
  const db = await SqlJsAdapter.open(null);
  const dl = await createDataLayer(db);

  // ── 1. Set ordering ───────────────────────────────────────────
  console.log("\n1. SET ORDERING");
  {
    const w = await dl.workoutService.startEmpty("ordering");
    const gid = await dl.workouts.addGroup(w.id, {
      id: "", groupType: "standard", order: 1, config: {}, entries: [],
    });
    const ex = await mkExercise(dl, "Ordering Lift", false);
    const eid = await dl.workouts.addEntry(gid, ex.id);

    await dl.workouts.addSet(eid, mkSet());
    const s2 = await dl.workouts.addSet(eid, mkSet());
    await dl.workouts.addSet(eid, mkSet());
    check("auto orders 1,2,3", await ordersOf(dl, w.id), [1, 2, 3]);

    await dl.workouts.removeSet(s2);
    check("resequenced after delete", await ordersOf(dl, w.id), [1, 2]);

    await dl.workouts.addSet(eid, mkSet());
    check("no duplicate after delete+add", await ordersOf(dl, w.id), [1, 2, 3]);

    await dl.workouts.addSet(eid, mkSet({ order: 10 }));
    check("explicit order honored", await ordersOf(dl, w.id), [1, 2, 3, 10]);
  }

  // ── 2. isAssisted round-trip + seed flow ──────────────────────
  console.log("\n2. ASSISTED FLAG");
  {
    const ex = await mkExercise(dl, "Assisted Test-Up", true);
    check("created assisted", (await dl.exercises.getById(ex.id))!.isAssisted, true);
    const updated = await dl.exercises.update(ex.id, { isAssisted: false });
    check("toggle persisted", updated!.isAssisted, false);

    await dl.seedService.seedCatalog({
      version: 2, catalogVersion: "test", generatedAt: "", count: 2,
      exercises: [
        { id: "seed-assisted-dip", name: "Seed Assisted Dip", type: "strength",
          equipment: "other", instructions: "", notes: "",
          primaryMuscles: [], secondaryMuscles: [], isAssisted: true, similar: [] },
        { id: "seed-bench", name: "Seed Bench", type: "strength",
          equipment: "barbells", instructions: "", notes: "",
          primaryMuscles: [], secondaryMuscles: [], similar: [] },
      ],
    }, []);
    check("seed flag true", (await dl.exercises.getById("seed-assisted-dip"))!.isAssisted, true);
    check("seed flag default false", (await dl.exercises.getById("seed-bench"))!.isAssisted, false);
  }

  // ── 3. Stats settings ─────────────────────────────────────────
  console.log("\n3. STATS SETTINGS");
  {
    const s = await dl.settings.getAll();
    check("defaults", s.stats, { countWarmupSets: false, countBodyweightVolume: true });
    await dl.settings.updateStats({ countWarmupSets: true });
    check("updated + persisted", (await dl.settings.getAll()).stats,
      { countWarmupSets: true, countBodyweightVolume: true });
    await dl.settings.updateStats({ countWarmupSets: false }); // restore
  }

  // ── 4/5. Volume semantics + policy parity ─────────────────────
  console.log("\n4. VOLUME SEMANTICS (SQL vs TS parity)");
  const RANGE = { from: "2000-01-01", to: "2100-01-01" };
  {
    const ex = await mkExercise(dl, "Volume Lift", false);
    const w = await dl.workoutService.startEmpty("volume");
    const gid = await dl.workouts.addGroup(w.id, {
      id: "", groupType: "standard", order: 1, config: {}, entries: [],
    });
    const eid = await dl.workouts.addEntry(gid, ex.id);

    const inputs: WorkoutSetInput[] = [
      mkSet({ weight: 10, reps: 10 }),                                        // total:      100 everywhere
      mkSet({ setType: "warmup", weight: 10, reps: 10 }),                     // warmup:     100 only when counted
      mkSet({ loadModifier: "assisted", weight: 20, reps: 10 }),              // assisted:   (70-20)*10 = 500
      mkSet({ loadModifier: "assisted", weight: 80, reps: 10 }),              // over-aid:   max(70-80,0)*10 = 0
      mkSet({ loadModifier: "added", weight: 10, reps: 10 }),                 // added:      (70+10)*10=800 / 100
      mkSet({ loadModifier: "bodyweight", weight: 0, reps: 10 }),             // bodyweight: 70*10=700 / 0
    ];
    for (const input of inputs) {
      const id = await dl.workouts.addSet(eid, input);
      await dl.workouts.completeSet(id);
    }
    await dl.workouts.finish(w.id);

    const hydrated = await dl.workouts.getById(w.id);
    const doneSets = hydrated!.exerciseGroups[0].entries[0].sets.filter(s => s.completed);
    const tsVolume = (p: StatsPolicy) =>
      doneSets.filter(s => setCounts(s, p)).reduce((n, s) => n + setVolume(s, p), 0);
    const tsHeaviest = (p: StatsPolicy) =>
      doneSets.filter(s => setCounts(s, p)).reduce((m, s) => Math.max(m, effectiveWeight(s, p)), 0);

    check("TS helper volumes", [tsVolume(POLICY_A), tsVolume(POLICY_B), tsVolume(POLICY_C)],
      [2100, 2200, 700]);

    for (const [label, policy, expected] of [
      ["A default", POLICY_A, 2100], ["B +warmup", POLICY_B, 2200], ["C bw off", POLICY_C, 700],
    ] as const) {
      const summaries = await dl.workouts.getSummaries(50, policy);
      check(`getSummaries volume (${label})`,
        summaries.find(s => s.id === w.id)?.totalVolumeKg, expected);

      const vot = await dl.visualization.getVolumeOverTime(RANGE, "full_body", undefined, policy);
      check(`volumeOverTime volume (${label})`, vot[0].series[0]?.volumeKg, expected);

      const heat = await dl.visualization.getHeatmapData(RANGE, policy);
      const chest = heat.find(h => h.muscleId === "chest");
      check(`heatmap chest volume (${label})`, chest?.totalVolumeKg, expected);
    }

    check("TS heaviest A/C", [tsHeaviest(POLICY_A), tsHeaviest(POLICY_C)], [80, 50]);
    for (const [label, policy, expected] of [
      ["A", POLICY_A, 80], ["C", POLICY_C, 50],
    ] as const) {
      const vot = await dl.visualization.getVolumeOverTime(RANGE, "full_body", undefined, policy);
      check(`heaviest effective weight (${label})`, vot[0].series[0]?.heaviestWeightKg, expected);
    }

    const setsA = (await dl.visualization.getVolumeOverTime(RANGE, "full_body", undefined, POLICY_A))[0].series[0]?.sets;
    const setsB = (await dl.visualization.getVolumeOverTime(RANGE, "full_body", undefined, POLICY_B))[0].series[0]?.sets;
    check("set counts exclude/include warmup", [setsA, setsB], [5, 6]);

    // Duration counts each workout once, however many sets it has.
    await db.runAsync("UPDATE workouts SET started_at = ?, finished_at = ? WHERE id = ?",
      ["2030-03-04T10:00:00.000Z", "2030-03-04T10:45:00.000Z", w.id]);
    const day = (await dl.visualization.getVolumeOverTime(RANGE, "full_body", undefined, POLICY_A))[0]
      .series.find(p => p.date === "2030-03-04");
    check("duration once per workout", [day?.durationMinutes, day?.workoutCount, day?.sets], [45, 1, 5]);
  }

  // ── 6. startFromTemplate assisted default ─────────────────────
  console.log("\n5. TEMPLATE START");
  {
    const assistedEx = await mkExercise(dl, "Template Assisted Up", true);
    const tmpl = await dl.templates.create({
      name: "T", exerciseGroups: [{
        id: "", groupType: "standard", order: 1, config: {},
        entries: [{
          id: "", exerciseId: assistedEx.id, order: 1, notes: "",
          setDefaults: { warmupSets: 1, workingSets: 1, targetReps: 10, restSeconds: 90, weightUnit: "kg" },
        }],
      }],
    });
    const tw = await dl.workoutService.startFromTemplate(tmpl.id);
    const mods = tw.exerciseGroups[0].entries[0].sets.map(s => s.loadModifier);
    check("template sets default to assisted", mods, ["assisted", "assisted"]);
  }

  // ── 7. Migration v2 → v3 (destructive rebuild) ────────────────
  console.log("\n6. MIGRATION v2 → v3");
  {
    const mdb = await SqlJsAdapter.open(null);
    await mdb.execAsync("CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);");
    await mdb.runAsync("INSERT INTO schema_meta (key, value) VALUES ('schema_version', '2')");
    await mdb.execAsync("CREATE TABLE exercises (id TEXT PRIMARY KEY, name TEXT NOT NULL);");
    await mdb.runAsync("INSERT INTO exercises (id, name) VALUES ('x', 'Old Exercise')");

    await initializeDatabase(mdb);

    const v = await mdb.getFirstAsync<{ value: string }>(
      "SELECT value FROM schema_meta WHERE key = 'schema_version'");
    check("version bumped to current", v?.value, String(SCHEMA_VERSION));
    const cols = await mdb.getAllAsync<{ name: string }>("PRAGMA table_info(exercises)");
    check("is_assisted column exists", cols.some(c => c.name === "is_assisted"), true);
    check("derived_from column exists", cols.some(c => c.name === "derived_from"), true);
    const remaining = await mdb.getAllAsync("SELECT id FROM exercises");
    check("old rows dropped (catalog reseeds on launch)", remaining.length, 0);
    mdb.close();
  }

  console.log(failures === 0 ? "\n✅ ALL CHECKS PASSED" : `\n❌ ${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(err => { console.error(err); process.exit(1); });
