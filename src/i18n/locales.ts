// ============================================================================
// Supported languages — single source for the data layer, the UI and the
// build scripts. Plain TS (no React / Expo imports) so Node scripts can use it.
// ============================================================================

/** Languages the app ships. "en" is the canonical source language. */
export const LOCALES = ["en", "es-419", "pt-BR"] as const;
export type Locale = typeof LOCALES[number];

/** Source language: catalog text in `exercises.*` columns is always English. */
export const SOURCE_LOCALE: Locale = "en";

/** Locales that have a translation pack (everything except the source). */
export const TRANSLATED_LOCALES = LOCALES.filter(l => l !== SOURCE_LOCALE) as
  Exclude<Locale, "en">[];

/** User-facing setting value: follow the phone, or force one language. */
export type LocalePreference = "auto" | Locale;

/** Native names, shown in the language picker regardless of current language. */
export const LOCALE_NATIVE_NAME: Record<Locale, string> = {
  "en": "English",
  "es-419": "Español (Latinoamérica)",
  "pt-BR": "Português (Brasil)",
};

/**
 * Tag passed to Intl / toLocaleDateString. Spanish uses Colombia as the
 * Latin-American reference for date wording.
 */
export const INTL_TAG: Record<Locale, string> = {
  "en": "en-US",
  "es-419": "es-CO",
  "pt-BR": "pt-BR",
};

export function isLocale(x: unknown): x is Locale {
  return typeof x === "string" && (LOCALES as readonly string[]).includes(x);
}

/**
 * Map a device language tag (e.g. "es-MX", "pt-PT", "en-GB", "nl-NL") to a
 * supported locale. Any Spanish → es-419, any Portuguese → pt-BR, else en.
 */
export function resolveDeviceLocale(tag: string | null | undefined): Locale {
  const lang = (tag ?? "").toLowerCase().split(/[-_]/)[0];
  if (lang === "es") return "es-419";
  if (lang === "pt") return "pt-BR";
  return "en";
}

export function resolveLocale(pref: LocalePreference, deviceTag: string | null | undefined): Locale {
  return pref === "auto" ? resolveDeviceLocale(deviceTag) : pref;
}
