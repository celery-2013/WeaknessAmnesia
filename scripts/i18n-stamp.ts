#!/usr/bin/env tsx
// ============================================================================
// Mark translations as up to date with the current English (re-stamp srcHash).
//
//   npm run i18n-stamp -- es-419 barbell-row bench-press   # specific ids
//   npm run i18n-stamp -- pt-BR --stale                    # every stale id
//   npm run i18n-stamp -- es-419 barbell-row --field notes # one field only
//
// Run this AFTER you have updated (or reviewed and kept) the translated text.
// Stamping without updating hides real staleness — that is the one way to
// break the srcHash system, so prefer listing ids explicitly.
// Also drops entries for exercises no longer in the catalog (orphans).
// ============================================================================

import { isLocale } from "../src/i18n/locales";
import {
  TEXT_FIELDS, checkTranslations, loadEnglishCatalog, readTranslationFile, srcHash,
  writeTranslationFile, type TextField,
} from "./lib/catalogI18n";

const args = process.argv.slice(2);
const locale = args[0];
if (!isLocale(locale) || locale === "en") {
  console.error("Usage: npm run i18n-stamp -- <es-419|pt-BR> (<id>... | --stale) [--field name|instructions|notes]");
  process.exit(1);
}
const fieldIdx = args.indexOf("--field");
const fieldArg = fieldIdx >= 0 ? args[fieldIdx + 1] : null;
if (fieldArg && !(TEXT_FIELDS as readonly string[]).includes(fieldArg)) {
  console.error(`Unknown field "${fieldArg}"`); process.exit(1);
}
const fields: readonly TextField[] = fieldArg ? [fieldArg as TextField] : TEXT_FIELDS;

const english = loadEnglishCatalog();
const file = readTranslationFile(locale);
if (!file) { console.error(`data/i18n/exercises.${locale}.json not found`); process.exit(1); }

const report = checkTranslations(english, file);
const ids = args.includes("--stale")
  ? report.stale.map(s => s.id)
  : args.slice(1).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--field");

let stamped = 0;
for (const id of ids) {
  const t = file.exercises[id];
  const src = english.get(id);
  if (!t) { console.warn(`⚠️  ${id}: no ${locale} translation (add it first)`); continue; }
  if (!src) { console.warn(`⚠️  ${id}: not in the catalog`); continue; }
  for (const f of fields) t.srcHash[f] = srcHash(src[f]);
  stamped++;
}
for (const id of report.orphaned) delete file.exercises[id];

writeTranslationFile(file);
console.log(`✅ ${locale}: stamped ${stamped} exercise(s) [${fields.join(", ")}]` +
  (report.orphaned.length ? `, removed ${report.orphaned.length} orphan(s)` : ""));
