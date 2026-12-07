import { createContext, useContext } from "react";
import { getLocales } from "expo-localization";
import { makeT, type TFunction } from "../i18n/translate";
import { resolveDeviceLocale, type Locale, type LocalePreference } from "../i18n/locales";

export interface I18nValue {
  /** Active language (resolved from the preference + phone language). */
  locale: Locale;
  /** What the user picked in Settings ("auto" = follow the phone). */
  preference: LocalePreference;
  t: TFunction;
  /** Persist a new preference and switch the app + catalog language. */
  setPreference: (pref: LocalePreference) => Promise<void>;
}

/** The phone's first preferred language tag, e.g. "es-CO"; null if unknown. */
export function deviceLanguageTag(): string | null {
  try {
    return getLocales()[0]?.languageTag ?? null;
  } catch {
    return null;
  }
}

/** Used before the database is open (loading / error screens). */
export function fallbackI18n(): I18nValue {
  const locale = resolveDeviceLocale(deviceLanguageTag());
  return { locale, preference: "auto", t: makeT(locale), setPreference: async () => {} };
}

export const I18nContext = createContext<I18nValue | null>(null);

/** Translator + current language. Must be used inside <DataLayerProvider>. */
export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within <DataLayerProvider>");
  return ctx;
}
