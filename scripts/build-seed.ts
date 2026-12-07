#!/usr/bin/env tsx
// ============================================================================
// Build Seed Assets
//
// Reads
//   data/catalog/exercises.json          English catalog: ids, type, equipment,
//                                        muscles, instructions, notes, similar
//   data/i18n/exercises.<locale>.json    translations + srcHash
//   data/i18n/aliases.<locale>.json      search aliases
//
// Writes the assets the app bundles:
//   assets/seed/exercises.seed.json            catalog + English text
//   assets/seed/exercises.text.<locale>.json   one text pack per translated language
//
// Fails (exit 1) on: missing translations, empty text, instruction step-count
// mismatches, duplicate names within a language, aliases that collide with
// another exercise's name. Warns on: stale translations (srcHash), notes
// paragraph mismatches, orphaned entries. `--strict` turns warnings into errors.
//
// Run whenever the dataset or a data/i18n file changes:  npm run build-seed
// ============================================================================

import { createHash } from "crypto";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { resolve } from "path";
import { MUSCLES, EXERCISE_TYPES, EQUIPMENT, slugify } from "../src/domain/taxonomy";
import { isAssistedExerciseName } from "../src/domain/assisted";
import { isHiddenExerciseName } from "../src/domain/catalog";
import { TRANSLATED_LOCALES, type Locale } from "../src/i18n/locales";
import { normalizeText } from "../src/i18n/normalize";
import type {
  ExerciseSeed, ExerciseSeedFile, ExerciseTextPack, ExerciseText,
} from "../src/services/SeedService";
import {
  checkTranslations, readAliasFile, readTranslationFile, type SourceText,
} from "./lib/catalogI18n";

/** One entry of data/catalog/exercises.json (hand-editable source). */
interface CatalogSourceExercise {
  id: string;
  name: string;
  type: string;
  equipment: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string;
  notes: string;
  /** [otherExerciseId, similarity 0–1] */
  similar: [string, number][];
}

export const CATALOG_SOURCE = "data/catalog/exercises.json";

const SEED_FORMAT_VERSION = 2;

const strict = process.argv.includes("--strict");
const errors: string[] = [];
const warnings: string[] = [];

/** Notes a translation tool or translator left for themselves (seen in the first es-419 pass). */
const TRANSLATOR_LEAK = /glosario|gloss[aá]rio|glossary|\b(translator|traductor|tradutor)\b/i;

const stepCount =(s: string) => (s.trim() ? s.trim().split("\n").length : 0);
const paragraphCount = (s: string) => (s.trim() ? s.trim().split(/\n\s*\n/).length : 0);

/** Load + validate aliases for one locale against the names visible in that locale. */
function loadAliases(
  locale: Locale, ids: Set<string>, namesById: Map<string, string>, englishById: Map<string, string>,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const file = readAliasFile(locale);
  if (!file) { warnings.push(`[${locale}] no aliases file`); return out; }
  if (!file.reviewed) {
    warnings.push(`[${locale}] aliases.${locale}.json has reviewed:false — NOT bundled`);
    return out;
  }
  // Every exercise name a user could see while in this locale (own + English).
  const owner = new Map<string, string>();
  for (const [id, n] of namesById) owner.set(normalizeText(n), id);
  for (const [id, n] of englishById) if (!owner.has(normalizeText(n))) owner.set(normalizeText(n), id);

  for (const [id, list] of Object.entries(file.aliases)) {
    if (!ids.has(id)) { warnings.push(`[${locale}] alias for unknown exercise "${id}"`); continue; }
    const kept: string[] = [];
    for (const a of list) {
      const key = normalizeText(a);
      if (!key) continue;
      const o = owner.get(key);
      if (o && o !== id) { errors.push(`[${locale}] alias "${a}" of ${id} is the name of ${o}`); continue; }
      if (o === id) continue; // same as its own name: redundant
      if (!kept.some(k => normalizeText(k) === key)) kept.push(a.trim());
    }
    if (kept.length) out.set(id, kept);
  }
  return out;
}

function main() {
  const srcPath = resolve(CATALOG_SOURCE);
  const raw: CatalogSourceExercise[] = JSON.parse(readFileSync(srcPath, "utf-8")).exercises;
  console.log(`📄 Read ${raw.length} exercises from ${CATALOG_SOURCE}`);

  const muscleIds = new Set<string>(MUSCLES.map(m => m.id));
  const typeIds = new Set<string>(EXERCISE_TYPES.map(t => t.id));
  const equipmentIds = new Set<string>(EQUIPMENT.map(e => e.id));
  const idSet = new Set(raw.map(e => e.id));
  if (idSet.size !== raw.length) errors.push("Duplicate exercise ids in the catalog");

  const exercises: ExerciseSeed[] = raw.map(e => {
    if (e.id !== slugify(e.name)) {
      warnings.push(`${e.id}: id is not the slug of its name ("${slugify(e.name)}") — ids never change, so this is fine after a rename`);
    }
    const checkMuscles = (list: string[], ctx: string) => list.filter(m => {
      if (!muscleIds.has(m)) errors.push(`${e.id}: unknown ${ctx} muscle "${m}"`);
      return muscleIds.has(m);
    });
    if (!typeIds.has(e.type)) errors.push(`${e.id}: unknown type "${e.type}"`);
    if (!equipmentIds.has(e.equipment)) errors.push(`${e.id}: unknown equipment "${e.equipment}"`);

    const primary = checkMuscles(e.primaryMuscles, "primary");
    const secondary = checkMuscles(e.secondaryMuscles, "secondary").filter(m => !primary.includes(m));
    const similar = (e.similar ?? []).filter(([sid]) => sid !== e.id && idSet.has(sid));

    const seed: ExerciseSeed = {
      id: e.id,
      name: e.name,
      type: e.type as ExerciseSeed["type"],
      equipment: e.equipment as ExerciseSeed["equipment"],
      instructions: e.instructions ?? "",
      notes: e.notes ?? "",
      primaryMuscles: primary,
      secondaryMuscles: secondary,
      isAssisted: isAssistedExerciseName(e.name),
      similar,
    };
    if (isHiddenExerciseName(e.name)) seed.isHidden = true;
    return seed;
  });

  const ids = new Set(exercises.map(e => e.id));
  const englishById = new Map(exercises.map(e => [e.id, e.name]));
  const hidden = new Set(exercises.filter(e => e.isHidden).map(e => e.id));

  // -- English checks ---------------------------------------------------------
  const checkTexts = (locale: Locale, get: (id: string) => SourceText | undefined) => {
    const seen = new Map<string, string>();
    for (const e of exercises) {
      const t = get(e.id);
      if (!t) continue;
      if (!t.name.trim()) errors.push(`[${locale}] ${e.id}: empty name`);
      for (const f of ["name", "instructions", "notes"] as const) {
        if (TRANSLATOR_LEAK.test(t[f])) errors.push(`[${locale}] ${e.id}: ${f} contains a translator/glossary note`);
      }
      if (!hidden.has(e.id)) {
        if (!t.instructions.trim()) errors.push(`[${locale}] ${e.id}: empty instructions`);
        if (!t.notes.trim()) errors.push(`[${locale}] ${e.id}: empty notes`);
        const key = normalizeText(t.name);
        const prev = seen.get(key);
        if (prev) errors.push(`[${locale}] duplicate name "${t.name}": ${prev} and ${e.id}`);
        else seen.set(key, e.id);
      }
    }
  };
  checkTexts("en", id => {
    const e = exercises.find(x => x.id === id)!;
    return { name: e.name, instructions: e.instructions, notes: e.notes };
  });

  const enAliases = loadAliases("en", ids, englishById, englishById);
  for (const e of exercises) {
    const a = enAliases.get(e.id);
    if (a) e.aliases = a;
  }

  // -- Translation packs -------------------------------------------------------
  const english = new Map<string, SourceText>(exercises.map(e => [e.id,
    { name: e.name, instructions: e.instructions, notes: e.notes }]));
  const packs: ExerciseTextPack[] = [];

  for (const locale of TRANSLATED_LOCALES) {
    const file = readTranslationFile(locale);
    if (!file) { errors.push(`[${locale}] data/i18n/exercises.${locale}.json not found`); continue; }

    const report = checkTranslations(english, file);
    for (const id of report.missing) errors.push(`[${locale}] missing translation for ${id}`);
    for (const id of report.orphaned) warnings.push(`[${locale}] translation for removed exercise ${id} (ignored)`);
    if (report.stale.length) {
      warnings.push(`[${locale}] ${report.stale.length} stale translations (English changed since translated): ` +
        report.stale.slice(0, 8).map(s => `${s.id} (${s.fields.join("+")})`).join(", ") +
        (report.stale.length > 8 ? ", …" : "") + ` — see npm run i18n-status`);
    }

    checkTexts(locale, id => file.exercises[id]);
    for (const e of exercises) {
      const t = file.exercises[e.id];
      if (!t) continue;
      if (stepCount(t.instructions) !== stepCount(e.instructions)) {
        errors.push(`[${locale}] ${e.id}: ${stepCount(t.instructions)} instruction steps, English has ${stepCount(e.instructions)}`);
      }
      if (paragraphCount(t.notes) !== paragraphCount(e.notes)) {
        warnings.push(`[${locale}] ${e.id}: ${paragraphCount(t.notes)} notes paragraphs, English has ${paragraphCount(e.notes)}`);
      }
    }

    const namesById = new Map(exercises.map(e => [e.id, file.exercises[e.id]?.name ?? e.name]));
    const aliases = loadAliases(locale, ids, namesById, englishById);

    const texts: Record<string, ExerciseText> = {};
    for (const e of exercises) {
      const t = file.exercises[e.id];
      if (!t) continue;
      const entry: ExerciseText = { name: t.name, instructions: t.instructions, notes: t.notes };
      const a = aliases.get(e.id);
      if (a) entry.aliases = a;
      texts[e.id] = entry;
    }
    packs.push({ version: SEED_FORMAT_VERSION, locale, catalogVersion: "", texts });
  }

  // -- Report and stop on errors ---------------------------------------------------
  const show = (label: string, list: string[]) => {
    if (!list.length) return;
    const uniq = [...new Set(list)];
    console.log(`${label} (${uniq.length}):`);
    for (const m of uniq.slice(0, 40)) console.log(`   ${m}`);
    if (uniq.length > 40) console.log(`   … and ${uniq.length - 40} more`);
  };
  show("⚠️  Warnings", warnings);
  show("❌ Errors", errors);
  if (errors.length || (strict && warnings.length)) {
    console.log("\nSeed NOT written.");
    process.exit(1);
  }

  // -- Catalog version = content hash, so it changes exactly when content does --
  const catalogVersion = createHash("sha256")
    .update(JSON.stringify({ f: SEED_FORMAT_VERSION, exercises, packs: packs.map(p => [p.locale, p.texts]) }))
    .digest("hex").slice(0, 16);
  for (const p of packs) p.catalogVersion = catalogVersion;

  const outDir = resolve("assets/seed");
  mkdirSync(outDir, { recursive: true });

  const exerciseFile: ExerciseSeedFile = {
    version: SEED_FORMAT_VERSION,
    catalogVersion,
    generatedAt: new Date().toISOString(),
    count: exercises.length,
    exercises,
  };

  const written: string[] = [];
  const write = (name: string, data: unknown) => {
    const p = resolve(outDir, name);
    writeFileSync(p, JSON.stringify(data));
    written.push(p);
  };
  write("exercises.seed.json", exerciseFile);
  for (const p of packs) write(`exercises.text.${p.locale}.json`, p);

  const kb = (p: string) => (readFileSync(p).length / 1024).toFixed(0);
  for (const p of written) console.log(`✅ ${p} (${kb(p)} KB)`);
  const totalSimilars = exercises.reduce((n, e) => n + e.similar.length, 0);
  const aliasCount = (m: { aliases?: string[] }[]) => m.reduce((n, x) => n + (x.aliases?.length ?? 0), 0);
  console.log(`🔗 ${totalSimilars} similarity links`);
  console.log(`🌐 languages: en${packs.map(p => ", " + p.locale).join("")} · aliases: en ${aliasCount(exercises)}` +
    packs.map(p => `, ${p.locale} ${aliasCount(Object.values(p.texts))}`).join(""));
  console.log(`🏷  catalogVersion ${catalogVersion} · ${hidden.size} hidden`);
}

main();
