#!/usr/bin/env tsx
// ============================================================================
// Test Run — Demonstrates the full data layer
// Usage: npm run seed && npm run test-run
// ============================================================================

import { resolve } from "path";
import { writeFileSync } from "fs";
import { SqlJsAdapter } from "../src/db/connection";
import { createDataLayer } from "../src/index";

function section(title: string) {
  console.log(`\n${"=".repeat(60)}\n${title}\n${"=".repeat(60)}`);
}

async function main() {
  const dbPath = resolve("data/workout-tracker.db");
  const db = await SqlJsAdapter.open(dbPath);
  const dl = await createDataLayer(db);

  // ── 1. Search exercises ──────────────────────────────────────
  section("1. EXERCISE SEARCH");

  const latExercises = await dl.exercises.search({ muscleIds: ["lats"] });
  console.log(`Exercises targeting lats: ${latExercises.length}`);
  for (const e of latExercises.slice(0, 5)) {
    console.log(`  • ${e.name} [${e.type}] — primary: ${e.primaryMuscles.join(", ")}`);
  }

  const tricepPrimary = await dl.exercises.search({ primaryMuscleIds: ["triceps"] });
  console.log(`\nExercises with triceps as PRIMARY: ${tricepPrimary.length}`);
  for (const e of tricepPrimary.slice(0, 5)) {
    console.log(`  • ${e.name}`);
  }

  const nameSearch = await dl.exercises.search({ query: "bench" });
  console.log(`\nSearch "bench": ${nameSearch.length} results`);
  for (const e of nameSearch.slice(0, 5)) console.log(`  • ${e.name}`);

  // Combined criteria: strength + dumbbells + chest group
  const combo = await dl.exercises.search({
    types: ["strength"], equipment: ["dumbbells"], muscleGroupIds: ["chest"],
  });
  console.log(`\nStrength + Dumbbells + Chest group: ${combo.length} results`);
  for (const e of combo.slice(0, 5)) {
    console.log(`  • ${e.name} [${e.type}/${e.equipment}] groups: ${e.muscleGroups.join(", ")}`);
  }

  // Similar exercises (embedding method)
  if (nameSearch.length > 0) {
    const similar = await dl.similarity.getSimilar(nameSearch[0].id, { limit: 5 });
    console.log(`\nSimilar to "${nameSearch[0].name}":`);
    for (const s of similar) console.log(`  • ${s.name} (${s.similarity.toFixed(3)})`);
    const emb = await dl.similarity.getEmbedding(nameSearch[0].id);
    console.log(`  Embedding: ${emb ? `${emb.dim}-dim (${emb.model})` : "not seeded"}`);
  }

  // ── 2. Create and run a workout ──────────────────────────────
  section("2. CREATE & RUN WORKOUT");

  const workout = await dl.workoutService.startEmpty("Pull Day Test");
  console.log(`Created workout: ${workout.id} — "${workout.name}"`);

  // Add a group with deadlift
  const deadlift = await dl.exercises.search({ query: "hack squat" });
  if (deadlift.length > 0) {
    const groupId = await dl.workouts.addGroup(workout.id, {
      id: "", groupType: "standard", order: 1, config: {},
      entries: [],
    });
    const entryId = await dl.workouts.addEntry(groupId, deadlift[0].id);

    // Add sets
    const setId1 = await dl.workouts.addSet(entryId, {
      order: 1, setType: "warmup", weight: 40, weightUnit: "kg",
      loadModifier: "total", reps: 10, durationSeconds: null,
      targetReps: 10, rpe: null, rir: null, restSeconds: 60,
      completed: false,
    });
    const setId2 = await dl.workouts.addSet(entryId, {
      order: 2, setType: "working", weight: 100, weightUnit: "kg",
      loadModifier: "total", reps: 5, durationSeconds: null,
      targetReps: 5, rpe: 8, rir: 2, restSeconds: 180,
      completed: false,
    });
    const setId3 = await dl.workouts.addSet(entryId, {
      order: 3, setType: "working", weight: 100, weightUnit: "kg",
      loadModifier: "total", reps: 5, durationSeconds: null,
      targetReps: 5, rpe: 9, rir: 1, restSeconds: 180,
      completed: false,
    });

    // Complete sets
    await dl.workouts.completeSet(setId1);
    await dl.workouts.completeSet(setId2);
    await dl.workouts.completeSet(setId3);
    console.log("  ✅ Added Hack Squat Machine: 1 warmup + 2 working sets, all completed");
  }

  // Add a superset group
  const pullUp = await dl.exercises.search({ query: "pull-up" });
  const curl = await dl.exercises.search({ query: "cable curl" });
  if (pullUp.length > 0 && curl.length > 0) {
    const groupId2 = await dl.workouts.addGroup(workout.id, {
      id: "", groupType: "superset", order: 2,
      config: { restBetweenRoundsSeconds: 90 },
      entries: [],
    });
    const pullUpEntryId = await dl.workouts.addEntry(groupId2, pullUp[0].id);
    const curlEntryId = await dl.workouts.addEntry(groupId2, curl[0].id);

    const s1 = await dl.workouts.addSet(pullUpEntryId, {
      order: 1, setType: "working", weight: 0, weightUnit: "kg",
      loadModifier: "bodyweight", reps: 8, durationSeconds: null,
      targetReps: 10, rpe: null, rir: null, restSeconds: 0,
      completed: false,
    });
    const s2 = await dl.workouts.addSet(curlEntryId, {
      order: 1, setType: "working", weight: 20, weightUnit: "kg",
      loadModifier: "total", reps: 12, durationSeconds: null,
      targetReps: 12, rpe: null, rir: null, restSeconds: 90,
      completed: false,
    });
    await dl.workouts.completeSet(s1);
    await dl.workouts.completeSet(s2);
    console.log("  ✅ Added superset: Pull-Up + Cable Curl, 1 round completed");
  }

  // Finish workout
  const finished = await dl.workouts.finish(workout.id);
  console.log(`  🏁 Workout finished: ${finished?.finishedAt}`);

  // ── 3. Carousel summaries ────────────────────────────────────
  section("3. CAROUSEL SUMMARIES");

  const summaries = await dl.workouts.getSummaries(5);
  for (const s of summaries) {
    const date = new Date(s.startedAt);
    const day = date.toLocaleDateString("en-US", { weekday: "short" });
    console.log(
      `  ${day} ${s.startedAt.split("T")[0]} — "${s.name}" ` +
      `(${s.durationMinutes}min, ${s.totalVolumeKg}kg) ` +
      `[${s.exerciseNames.join(", ")}]`
    );
  }

  // ── 4. Clone workout ────────────────────────────────────────
  section("4. CLONE FROM PAST WORKOUT");

  const clone = await dl.workoutService.cloneFromPast(workout.id, "Pull Day v2");
  console.log(`  Cloned as: "${clone.name}" (${clone.id})`);
  console.log(`  Created from: ${clone.createdFrom}`);
  console.log(`  Groups: ${clone.exerciseGroups.length}, Status: ${clone.status}`);
  for (const g of clone.exerciseGroups) {
    console.log(`    [${g.groupType}] ${g.entries.map(e => e.exerciseId).join(" + ")}`);
    for (const e of g.entries) {
      console.log(`      Sets: ${e.sets.length}, all completed=${e.sets.every(s => s.completed)}`);
    }
  }

  // ── 5. Save as template ─────────────────────────────────────
  section("5. SAVE AS TEMPLATE");

  const template = await dl.workoutService.saveAsTemplate(workout.id, "Pull Day Template");
  console.log(`  Template: "${template.name}" (${template.id})`);
  for (const g of template.exerciseGroups) {
    console.log(`    [${g.groupType}]`);
    for (const e of g.entries) {
      console.log(`      ${e.exerciseId}: ${e.setDefaults.warmupSets}W + ${e.setDefaults.workingSets}S × ${e.setDefaults.targetReps}r, rest ${e.setDefaults.restSeconds}s`);
    }
  }

  // ── 6. Heatmap / Visualization ──────────────────────────────
  section("6. HEATMAP (MuscleIntensity)");

  const today = new Date().toISOString().split("T")[0];
  const heatmap = await dl.visualization.getHeatmapData({
    from: "2020-01-01", to: today + "T23:59:59Z",
  });
  console.log(`  Muscles trained: ${heatmap.length}`);
  for (const mi of heatmap) {
    console.log(
      `  ${mi.muscleName.padEnd(20)} ` +
      `Sets: ${String(mi.primarySets).padStart(2)}p + ${String(mi.secondarySets).padStart(2)}s = ${String(mi.totalSets).padStart(2)}t | ` +
      `Vol: ${mi.primaryVolumeKg.toFixed(0).padStart(6)}p + ${mi.secondaryVolumeKg.toFixed(0).padStart(6)}s = ${mi.totalVolumeKg.toFixed(0).padStart(6)}t kg`
    );
  }

  const grouped = await dl.visualization.getGroupedIntensity({
    from: "2020-01-01", to: today + "T23:59:59Z",
  });
  console.log(`\n  Grouped by muscle group:`);
  for (const g of grouped) {
    console.log(`    ${g.muscleGroupName}: ${g.totalSets} sets, ${g.totalVolumeKg.toFixed(0)} kg`);
  }

  // ── 7. Export ────────────────────────────────────────────────
  section("7. EXPORT");

  const backup = await dl.exportService.fullBackup();
  const backupPath = resolve("data/full-backup.json");
  writeFileSync(backupPath, JSON.stringify(backup, null, 2));
  console.log(`  Full backup: ${backupPath}`);
  console.log(`    Exercises: ${backup.data.exercises?.length}`);
  console.log(`    Workouts: ${backup.data.workouts?.length}`);
  console.log(`    Templates: ${backup.data.templates?.length}`);

  const csvRows = await dl.exportService.toCsvRows();
  const csvString = dl.exportService.csvRowsToString(csvRows);
  const csvPath = resolve("data/workouts.csv");
  writeFileSync(csvPath, csvString);
  console.log(`  CSV export: ${csvPath} (${csvRows.length} rows)`);

  // ── 8. Create user exercise ──────────────────────────────────
  section("8. CREATE USER EXERCISE");

  const custom = await dl.exercises.create({
    name: "Banda de Resistencia - Hip Abduction",
    type: "strength",
    equipment: "bands",
    instructions: "1. Coloca la banda alrededor de tus rodillas.\n2. ...",
    notes: "Ejercicio personalizado para abductores.",
    primaryMuscles: ["abductors"],
    secondaryMuscles: ["glutes"],
    media: { images: [], videoUrl: null },
    isUserCreated: true,
    isAssisted: false,
  });
  console.log(`  Created: "${custom.name}" (${custom.id})`);
  console.log(`  Type: ${custom.type}, User-created: ${custom.isUserCreated}`);

  // ── 9. Create quick leg routine and test the search capability ──────────────────────────────────
  const legGroup = await dl.workouts.addGroup(workout.id, { id: "", groupType: "standard", order: 3, config: {}, entries: [] });
  const squat = await dl.exercises.search({ query: "squat" });

  if (squat.length > 0) {
    const squatEntry = await dl.workouts.addEntry(legGroup, squat[0].id);
    await dl.workouts.completeSet(await dl.workouts.addSet(squatEntry, { order: 1, setType: "working", weight: 120, weightUnit: "kg", loadModifier: "total", reps: 5, durationSeconds: null, targetReps: 5, rpe: 8, rir: null, restSeconds: 120, completed: false }));
  }

  // Test the new search capability
  section("9. SEARCH WORKOUTS");
  const searchResults = await dl.workouts.searchWorkouts("Pull Day Test");
  console.log(`Found ${searchResults.length} workouts matching 'Pull Day Test'`);
  console.log(`Primary Muscles: ${searchResults[0]?.primaryMuscleNames.join(", ")}`);

  // Cleanup
  db.save();
  db.close();

  section("DONE ✅");
  console.log("  All tests passed. Database saved.\n");
}

main().catch(err => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
