#!/usr/bin/env tsx
// ============================================================================
// Translation status — which catalog translations are missing or out of date.
//
//   npm run i18n-status                  # summary for every language
//   npm run i18n-status -- es-419 --list # every stale id with changed fields
//   npm run i18n-status -- --json        # machine-readable
//
// "Stale" = the English text changed after the translation was made: the
// translation's srcHash for that field no longer matches the current English.
// After updating the translation, run npm run i18n-stamp to mark it current.
// ============================================================================

import { TRANSLATED_LOCALES, isLocale } from "../src/i18n/locales";
import { checkTranslations, loadEnglishCatalog, readTranslationFile } from "./lib/catalogI18n";

const args = process.argv.slice(2);
const only = args.filter(isLocale);
const list = args.includes("--list");
const json = args.includes("--json");

const english = loadEnglishCatalog();
const locales = only.length ? only.filter(l => l !== "en") : TRANSLATED_LOCALES;
const out: Record<string, ReturnType<typeof checkTranslations>> = {};

for (const l of locales) out[l] = checkTranslations(english, readTranslationFile(l as never));

if (json) {
  console.log(JSON.stringify(out, null, 2));
} else {
  console.log(`English catalog: ${english.size} exercises\n`);
  for (const [l, r] of Object.entries(out)) {
    const ok = english.size - r.missing.length - r.stale.length;
    console.log(`${l}: ${ok} up to date · ${r.stale.length} stale · ${r.missing.length} missing · ${r.orphaned.length} orphaned`);
    if (list || r.stale.length + r.missing.length <= 15) {
      for (const s of r.stale) console.log(`   stale    ${s.id}  (${s.fields.join(", ")})`);
      for (const id of r.missing) console.log(`   missing  ${id}`);
      for (const id of r.orphaned) console.log(`   orphaned ${id}`);
    } else {
      console.log(`   (use --list to see them)`);
    }
  }
}
