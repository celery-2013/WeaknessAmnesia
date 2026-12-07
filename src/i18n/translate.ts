// ============================================================================
// translate() — tiny, dependency-free string lookup.
//
// Why not i18next: three languages and a few hundred strings don't need it,
// and it requires Intl.PluralRules, which Hermes doesn't ship on every
// Android build. This module is plain TS so the data layer and Node scripts
// use the same dictionaries as the UI.
//
// Keys are type-checked: `en` defines the key set and every other dictionary
// is typed `Record<StringKey, string>`, so a missing translation is a compile
// error, not a runtime surprise.
//
// Interpolation: "{name}" placeholders.  Plurals: define `key_one` and
// `key_other` and call t("key", { count }).
// ============================================================================

import { en, type StringKey } from "./strings/en";
import { es419 } from "./strings/es-419";
import { ptBR } from "./strings/pt-BR";
import type { Locale } from "./locales";

export type { StringKey };

const DICTS: Record<Locale, Record<StringKey, string>> = {
  "en": en,
  "es-419": es419,
  "pt-BR": ptBR,
};

/** Base keys that have `_one` / `_other` variants. */
export type PluralKey = StringKey extends infer K
  ? K extends `${infer B}_other` ? B : never
  : never;

export type TParams = Record<string, string | number>;

/**
 * Singular only for exactly 1, in all three languages. (CLDR also treats 0
 * as singular in pt, but "0 exercícios" reads more naturally in the UI than
 * "0 exercício", so we deliberately don't.)
 */
export function pluralCategory(_locale: Locale, n: number): "one" | "other" {
  return Math.abs(n) === 1 ? "one" : "other";
}

function interpolate(s: string, params?: TParams): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
}

export function translate(locale: Locale, key: StringKey | PluralKey, params?: TParams): string {
  const dict = DICTS[locale] ?? en;
  let resolved: string | undefined;
  if (params && typeof params.count === "number") {
    const cat = pluralCategory(locale, params.count);
    resolved = (dict as Record<string, string>)[`${key}_${cat}`]
      ?? (dict as Record<string, string>)[`${key}_other`];
  }
  resolved ??= (dict as Record<string, string>)[key] ?? (en as Record<string, string>)[key] ?? key;
  return interpolate(resolved, params);
}

/** Bound translator for one locale. */
export type TFunction = (key: StringKey | PluralKey, params?: TParams) => string;
export const makeT = (locale: Locale): TFunction => (key, params) => translate(locale, key, params);

/** For runtime-built keys (e.g. `muscle.${id}`); falls back to `fallback`. */
export function translateDynamic(locale: Locale, key: string, fallback: string): string {
  const dict = DICTS[locale] as Record<string, string>;
  return dict[key] ?? (en as Record<string, string>)[key] ?? fallback;
}
