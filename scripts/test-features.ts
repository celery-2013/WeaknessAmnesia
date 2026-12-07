#!/usr/bin/env tsx
// End-to-end checks: prefill, PR detection, sorting, sharing and template import.
import { SqlJsAdapter } from "../src/db/connection";
import { createDataLayer, type DataLayer } from "../src/index";
import { initializeDatabase } from "../src/db/schema";

let passed = 0, failed = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "✅" : "❌"} ${label}${ok ? "" : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
  ok ? passed++ : failed++;
}

async function seedMinimal(dl: DataLayer) {
  await dl.exercises.create({
    id: "bench-press", name: "Bench Press", type: "strength", equipment: "barbells",
    instructions: "", notes: "", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"],
    media: { images: [], videoUrl: null }, isUserCreated: false, isAssisted: false,
  });
  await dl.exercises.create({
    id: "squat", name: "Squat", type: "strength", equipment: "barbells",
    instructions: "", notes: "", primaryMuscles: ["quads"], secondaryMuscles: ["glutes"],
    media: { images: [], videoUrl: null }, isUserCreated: false, isAssisted: false,
  });
}

async function logSession(dl: DataLayer, name: string, exerciseId: string, sets: [number, number][], daysAgo: number) {
  const w = await dl.workoutService.startEmpty(name);
  const gid = await dl.workouts.addGroup(w.id, { id: "", groupType: "standard", order: 1, config: {}, entries: [] });
  const eid = await dl.workouts.addEntry(gid, exerciseId);
  let order = 1;
  for (const [weight, reps] of sets) {
    const sid = await dl.workouts.addSet(eid, {
      order: order++, setType: "working", weight, weightUnit: "kg",
      loadModifier: "total", reps, durationSeconds: null, targetReps: null,
      rpe: null, rir: null, restSeconds: 90, completed: false,
    });
    await dl.workouts.completeSet(sid);
  }
  await dl.workouts.finish(w.id);
  // backdate
  const start = new Date(Date.now() - daysAgo * 86400000).toISOString();
  await dl.workouts.updateTimes(w.id, start, start);
  return w.id;
}

async function main() {
  const db = await SqlJsAdapter.open(null);
  await initializeDatabase(db);
  const dl = await createDataLayer(db);
  await seedMinimal(dl);

  console.log("\n1. PREFILL FROM LAST SESSION");
  await logSession(dl, "Old bench day", "bench-press", [[60, 10], [70, 8], [80, 5]], 7);
  const prefill = await dl.workoutService.prefillSetsFor("bench-press");
  check("prefill copies 3 sets", prefill.length, 3);
  check("prefill weights match", prefill.map(s => s.weight), [60, 70, 80]);
  check("prefill reps match", prefill.map(s => s.reps), [10, 8, 5]);
  check("prefill sets are unchecked", prefill.every(s => !s.completed), true);
  const prefillFresh = await dl.workoutService.prefillSetsFor("squat");
  check("never-trained → single blank set", prefillFresh.length, 1);

  // toggle off
  await dl.settings.updateWorkoutPrefs({ prefillLastSession: false });
  const noPrefill = await dl.workoutService.prefillSetsFor("bench-press");
  check("prefill off → single blank set", noPrefill.length, 1);
  await dl.settings.updateWorkoutPrefs({ prefillLastSession: true });

  console.log("\n2. PERSONAL RECORD DETECTION");
  // best bench so far = 80kg. A 100kg set is a PR; a 75 is not.
  const isPr100 = await dl.workoutService.checkPersonalRecord(
    "bench-press", { setType: "working", loadModifier: "total", weight: 100 }, "phantom");
  check("100kg > 80kg is a PR", isPr100, true);
  const isPr75 = await dl.workoutService.checkPersonalRecord(
    "bench-press", { setType: "working", loadModifier: "total", weight: 75 }, "phantom");
  check("75kg < 80kg is not a PR", isPr75, false);
  const isPrWarmup = await dl.workoutService.checkPersonalRecord(
    "bench-press", { setType: "warmup", loadModifier: "total", weight: 100 }, "phantom");
  check("warmup never a PR", isPrWarmup, false);

  // lookback window: a set 200 days ago shouldn't count for a 6m window
  await logSession(dl, "Ancient PR", "squat", [[300, 1]], 200);
  await dl.settings.updateWorkoutPrefs({ prLookback: "6m" });
  const isPrSquat = await dl.workoutService.checkPersonalRecord(
    "squat", { setType: "working", loadModifier: "total", weight: 100 }, "phantom");
  check("100kg squat is PR when 300kg is outside 6m window", isPrSquat, true);
  await dl.settings.updateWorkoutPrefs({ prLookback: "all" });
  const isPrSquatAll = await dl.workoutService.checkPersonalRecord(
    "squat", { setType: "working", loadModifier: "total", weight: 100 }, "phantom");
  check("100kg squat not PR against all-time 300kg", isPrSquatAll, false);

  console.log("\n3. FREQUENCY SORT");
  // bench trained 2×; squat trained 2× (normal + ancient). Add one more bench
  // session so bench=3 > squat=2 and the ordering is unambiguous.
  await logSession(dl, "Extra bench", "bench-press", [[60, 5]], 2);
  const mostUsed = await dl.exercises.search({ sort: "most_used" });
  check("most_used ranks bench before squat", mostUsed.findIndex(e => e.id === "bench-press") < mostUsed.findIndex(e => e.id === "squat"), true);
  const leastUsed = await dl.exercises.search({ sort: "least_used" });
  check("least_used ranks squat before bench", leastUsed.findIndex(e => e.id === "squat") < leastUsed.findIndex(e => e.id === "bench-press"), true);

  console.log("\n4. DERIVED-COPY ON CATALOG EDIT");
  const original = await dl.exercises.getByName("Bench Press");
  const copy = await dl.exercises.create({
    name: "Bench Press", type: "strength", equipment: "dumbbells",
    instructions: "my cues", notes: "", primaryMuscles: ["chest"], secondaryMuscles: [],
    media: { images: [], videoUrl: null }, isUserCreated: true, isAssisted: false,
    derivedFromId: original!.id,
  });
  check("copy links to original", copy.derivedFromId, original!.id);
  check("original untouched (barbells)", (await dl.exercises.getById(original!.id))!.equipment, "barbells");

  console.log("\n5. SHARE & IMPORT WORKOUTS");
  const allWorkouts = await dl.workouts.getSummaries(50);
  const benchWorkout = allWorkouts.find(w => w.name === "Old bench day")!;
  const envelope = await dl.exportService.exportWorkoutsByIds([benchWorkout.id]);
  check("envelope embeds referenced exercise", (envelope.data.exercises ?? []).some(e => e.id === "bench-press"), true);
  check("envelope has 1 workout", envelope.data.workouts?.length, 1);

  // import into a fresh DB (no exercises) → recreates from embedded def
  const db2 = await SqlJsAdapter.open(null);
  await initializeDatabase(db2);
  const dl2 = await createDataLayer(db2);
  const report = await dl2.workoutImport.importAsTemplates(envelope);
  check("import created 1 template", report.templatesCreated, 1);
  check("import recreated missing exercise", report.exercisesCreated.includes("Bench Press"), true);
  const recreated = await dl2.exercises.getByName("Bench Press");
  check("recreated exercise keeps muscle activation", recreated?.primaryMuscles, ["chest"]);

  console.log(`\n${failed === 0 ? "✅ ALL FEATURE CHECKS PASSED" : `❌ ${failed} CHECK(S) FAILED`} (${passed} passed)`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
