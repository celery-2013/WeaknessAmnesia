import type { DatabaseAdapter, AppSettings, UserProfile, RestTimerSettings, DisplaySettings, WorkoutPrefs, StatsSettings } from "../types";
import { isLocale, type LocalePreference } from "../i18n/locales";

type SettingsKey = "user" | "restTimer" | "display" | "stats" | "workoutPrefs" | "language";

const DEFAULT_STATS: StatsSettings = {
  countWarmupSets: false,
  countBodyweightVolume: true,
};

export class SettingsRepository {
  constructor(private db: DatabaseAdapter) {}

  async getAll(): Promise<AppSettings> {
    return {
      user: {
        name: "", gender: "unspecified", bodyweightKg: 70, preferredUnit: "kg",
        ...(await this.get<Partial<UserProfile>>("user") ?? {}),
      },
      restTimer: await this.get<RestTimerSettings>("restTimer") ??
        { defaultWarmupSeconds: 60, defaultWorkingSeconds: 120, defaultDropSeconds: 30, vibration: true, sound: true },
      display: await this.get<DisplaySettings>("display") ??
        { carouselItems: 10, heatmapDefaultDays: 30 },
      stats: {
        ...DEFAULT_STATS,
        ...(await this.get<Partial<StatsSettings>>("stats") ?? {}),
      },
      workoutPrefs: {
        prefillLastSession: true, prLookback: "all", prSinceDate: null,
        ...(await this.get<Partial<WorkoutPrefs>>("workoutPrefs") ?? {}),
      },
      language: await this.getLanguage(),
    };
  }

  /** "auto" (follow the phone) unless the user picked a language in Settings. */
  async getLanguage(): Promise<LocalePreference> {
    const v = await this.get<string>("language");
    return v && isLocale(v) ? v : "auto";
  }

  async setLanguage(pref: LocalePreference): Promise<void> {
    await this.set("language", pref);
  }

  async get<T>(key: SettingsKey): Promise<T | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = ?", [key]
    );
    return row ? JSON.parse(row.value) as T : null;
  }

  async set<T>(key: SettingsKey, value: T): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, JSON.stringify(value)]
    );
  }

  async updateUser(updates: Partial<UserProfile>): Promise<UserProfile> {
    const current: UserProfile = {
      name: "", gender: "unspecified", bodyweightKg: 70, preferredUnit: "kg",
      ...(await this.get<Partial<UserProfile>>("user") ?? {}),
    };
    const merged = { ...current, ...updates };
    await this.set("user", merged);
    return merged;
  }

  async updateRestTimer(updates: Partial<RestTimerSettings>): Promise<RestTimerSettings> {
    const current = await this.get<RestTimerSettings>("restTimer") ??
      { defaultWarmupSeconds: 60, defaultWorkingSeconds: 120, defaultDropSeconds: 30, vibration: true, sound: true };
    const merged = { ...current, ...updates };
    await this.set("restTimer", merged);
    return merged;
  }

  async updateStats(updates: Partial<StatsSettings>): Promise<StatsSettings> {
    const current: StatsSettings = {
      ...DEFAULT_STATS,
      ...(await this.get<Partial<StatsSettings>>("stats") ?? {}),
    };
    const merged = { ...current, ...updates };
    await this.set("stats", merged);
    return merged;
  }
  async updateWorkoutPrefs(updates: Partial<WorkoutPrefs>): Promise<WorkoutPrefs> {
    const current: WorkoutPrefs = {
      prefillLastSession: true, prLookback: "all", prSinceDate: null,
      ...(await this.get<Partial<WorkoutPrefs>>("workoutPrefs") ?? {}),
    };
    const merged = { ...current, ...updates };
    await this.set("workoutPrefs", merged);
    return merged;
  }
}
