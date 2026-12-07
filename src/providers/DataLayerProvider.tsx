import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode,
} from "react";
import { ActivityIndicator, View, Text, StyleSheet } from "react-native";
import { ExpoSqliteAdapter } from "../db/expo-connection";
import { createDataLayer, type DataLayer } from "../index";
import exerciseSeed from "../../assets/seed/exercises.seed.json";
import textEs419 from "../../assets/seed/exercises.text.es-419.json";
import textPtBR from "../../assets/seed/exercises.text.pt-BR.json";
import type { ExerciseSeedFile, ExerciseTextPack } from "../services/SeedService";
import { makeT } from "../i18n/translate";
import { resolveLocale, type Locale, type LocalePreference } from "../i18n/locales";
import { I18nContext, deviceLanguageTag, fallbackI18n, type I18nValue } from "./I18nProvider";

// Context
const DataLayerContext = createContext<DataLayer | null>(null);

/**
 * Hook to access the data layer from any screen.
 * Throws if used outside of DataLayerProvider.
 */
export function useDataLayer(): DataLayer {
  const ctx = useContext(DataLayerContext);
  if (!ctx) throw new Error("useDataLayer must be used within <DataLayerProvider>");
  return ctx;
}

const TEXT_PACKS = [textEs419, textPtBR] as unknown as ExerciseTextPack[];

/**
 * Provider that initializes the database, seeds/upgrades the exercise catalog
 * (whenever the bundled catalogVersion differs from the installed one) and
 * owns the app language. Wrap your app root with this.
 */
export function DataLayerProvider({ children }: { children: ReactNode }) {
  const [dataLayer, setDataLayer] = useState<DataLayer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preference, setPreferenceState] = useState<LocalePreference>("auto");
  const [locale, setLocale] = useState<Locale>(() => fallbackI18n().locale);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        const db = await ExpoSqliteAdapter.open("workout-tracker.db");
        const dl = await createDataLayer(db);

        // Language first, so the first screen already renders in it.
        const pref = await dl.settings.getLanguage();
        const loc = resolveLocale(pref, deviceLanguageTag());
        dl.setLocale(loc);

        const seed = exerciseSeed as unknown as ExerciseSeedFile;
        const result = await dl.seedService.seedCatalogIfNeeded(seed, TEXT_PACKS);
        console.log(result.seeded
          ? `[DataLayer] Catalog ${result.catalogVersion}: ${result.exercises} exercises, ` +
            `${result.translations} translations, ${result.similarLinks} similarity links` +
            (result.removed || result.hidden ? ` (${result.removed} removed, ${result.hidden} hidden)` : "")
          : `[DataLayer] Catalog ${seed.catalogVersion} already installed`);

        if (!cancelled) {
          setPreferenceState(pref);
          setLocale(loc);
          setDataLayer(dl);
        }

      } catch (err) {
        console.error("[DataLayer] Init failed:", err);
        if (!cancelled) setError(String(err));
      }
    }

    init();
    return () => { cancelled = true; };
  }, []);

  const setPreference = useCallback(async (pref: LocalePreference) => {
    if (!dataLayer) return;
    await dataLayer.settings.setLanguage(pref);
    const loc = resolveLocale(pref, deviceLanguageTag());
    dataLayer.setLocale(loc);
    setPreferenceState(pref);
    setLocale(loc);
  }, [dataLayer]);

  const i18n = useMemo<I18nValue>(
    () => ({ locale, preference, t: makeT(locale), setPreference }),
    [locale, preference, setPreference],
  );

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{i18n.t("common.databaseError")}</Text>
        <Text style={styles.errorDetail}>{error}</Text>
      </View>
    );
  }

  if (!dataLayer) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#FCF259" />
        <Text style={styles.loadingText}>{i18n.t("common.loading")}</Text>
      </View>
    );
  }

  return (
    <DataLayerContext.Provider value={dataLayer}>
      <I18nContext.Provider value={i18n}>
        {children}
      </I18nContext.Provider>
    </DataLayerContext.Provider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#000957",
  },
  loadingText: {
    color: "#FCF259",
    marginTop: 16,
    fontSize: 16,
  },
  errorText: {
    color: "#ff6b6b",
    fontSize: 20,
    fontWeight: "bold",
    marginBottom: 8,
  },
  errorDetail: {
    color: "#fff",
    fontSize: 14,
    paddingHorizontal: 32,
    textAlign: "center",
  },
});
