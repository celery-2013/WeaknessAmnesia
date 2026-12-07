// ============================================================================
// Shared helpers for the catalog translation files in data/i18n/.
// Used by apply-rewrite, build-seed and i18n-status / i18n-stamp.
// See docs/i18n.md for the workflow.
// ============================================================================

import { createHash } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import type { Locale } from "../../src/i18n/locales";

/** The translatable fields of a catalog exercise. */
export const TEXT_FIELDS = ["name", "instructions", "notes"] as const;
export type TextField = typeof TEXT_FIELDS[number];

export type SourceText = Record<TextField, string>;

/**
 * srcHash: first 12 hex chars of SHA-256 over the exact English text a
 * translation was made from. One hash per field, so a stale check can say
 * "the notes changed" rather than just "something changed".
 */
export function srcHash(englishText: string): string {
  return createHash("sha256").update(englishText ?? "", "utf8").digest("hex").slice(0, 12);
}

export function hashAll(src: SourceText): Record<TextField, string> {
  return {
    name: srcHash(src.name),
    instructions: srcHash(src.instructions),
    notes: srcHash(src.notes),
  };
}

export interface TranslationEntry extends SourceText {
  srcHash: Record<TextField, string>;
}

/** data/i18n/exercises.<locale>.json */
export interface TranslationFile {
  locale: Locale;
  sourceLocale: "en";
  /** exerciseId → translated text (sorted by id for stable diffs) */
  exercises: Record<string, TranslationEntry>;
}

/** data/i18n/aliases.<locale>.json — kept apart so editing aliases never touches srcHash. */
export interface AliasFile {
  locale: Locale;
  /** false while a file holds aliases nobody has reviewed yet (not bundled) */
  reviewed: boolean;
  aliases: Record<string, string[]>;
}

export const I18N_DIR = resolve("data/i18n");
export const translationPath = (l: Locale) => resolve(I18N_DIR, `exercises.${l}.json`);
export const aliasPath = (l: Locale) => resolve(I18N_DIR, `aliases.${l}.json`);

export function readTranslationFile(l: Locale): TranslationFile | null {
  const p = translationPath(l);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf-8")) : null;
}

export function writeTranslationFile(file: TranslationFile): void {
  const sorted: Record<string, TranslationEntry> = {};
  for (const id of Object.keys(file.exercises).sort()) sorted[id] = file.exercises[id];
  writeFileSync(translationPath(file.locale),
    JSON.stringify({ ...file, exercises: sorted }, null, 2) + "\n");
}

export function readAliasFile(l: Locale): AliasFile | null {
  const p = aliasPath(l);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf-8")) : null;
}

export function writeAliasFile(file: AliasFile): void {
  const sorted: Record<string, string[]> = {};
  for (const id of Object.keys(file.aliases).sort()) sorted[id] = file.aliases[id];
  writeFileSync(aliasPath(file.locale), JSON.stringify({ ...file, aliases: sorted }, null, 2) + "\n");
}

/** English source text by exercise id, from data/catalog/exercises.json. */
export function loadEnglishCatalog(): Map<string, SourceText> {
  const raw: { id: string; name: string; instructions: string; notes: string }[] =
    JSON.parse(readFileSync(resolve("data/catalog/exercises.json"), "utf-8")).exercises;
  return new Map(raw.map(e => [e.id, {
    name: e.name, instructions: e.instructions ?? "", notes: e.notes ?? "",
  }]));
}

export type StaleReport = {
  missing: string[];                         // ids with no translation
  stale: { id: string; fields: TextField[] }[]; // English changed since translation
  orphaned: string[];                        // translated ids no longer in catalog
};

/** Compare a translation file against the current English source. */
export function checkTranslations(
  english: Map<string, SourceText>, file: TranslationFile | null,
): StaleReport {
  const report: StaleReport = { missing: [], stale: [], orphaned: [] };
  const entries = file?.exercises ?? {};
  for (const [id, src] of english) {
    const t = entries[id];
    if (!t) { report.missing.push(id); continue; }
    const fields = TEXT_FIELDS.filter(f => t.srcHash?.[f] !== srcHash(src[f]));
    if (fields.length > 0) report.stale.push({ id, fields });
  }
  for (const id of Object.keys(entries)) if (!english.has(id)) report.orphaned.push(id);
  return report;
}
