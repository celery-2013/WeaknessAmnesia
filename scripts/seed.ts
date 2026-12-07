#!/usr/bin/env tsx
// ============================================================================
// Seed Script — populate the laptop (sql.js) database from the seed assets.
// Run `npm run build-seed` first if the source dataset changed.
// Usage: npm run seed
// ============================================================================

import { resolve } from "path";
import { SqlJsAdapter } from "../src/db/connection";
import { createDataLayer } from "../src/index";
import { loadSeedAssets } from "./lib/seedAssets";

async function main() {
  const dbPath = resolve("data/workout-tracker.db");
  console.log(`📂 Database: ${dbPath}`);

  const db = await SqlJsAdapter.open(dbPath);
  const dl = await createDataLayer(db);

  const { base, packs } = loadSeedAssets();

  const r = await dl.seedService.seedCatalogIfNeeded(base, packs);
  if (!r.seeded) {
    console.log(`⏭️  Catalog ${base.catalogVersion} already seeded`);
  } else {
    console.log(`✅ catalog ${r.catalogVersion}: ${r.exercises} exercises, ${r.muscleLinks} muscle links, ` +
      `${r.similarLinks} similarity links, ${r.translations} translations` +
      (r.removed || r.hidden ? ` (${r.removed} removed, ${r.hidden} hidden)` : ""));
  }


  console.log(`\n📊 Total exercises: ${await dl.exercises.count()}`);
  const groups = await dl.muscles.getAllGroups();
  console.log(`💪 Muscle groups: ${groups.length}`);
  for (const g of groups) {
    console.log(`   ${g.name} (${g.region}): ${g.muscles.map(m => m.name).join(", ")}`);
  }

  db.save();
  db.close();
  console.log(`\n💾 Database saved to ${dbPath}`);
}

main().catch(err => {
  console.error("❌ Seed failed:", err);
  process.exit(1);
});
