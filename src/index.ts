// ============================================================================
// Workout Tracker — Public API
// ============================================================================

export * from "./types";
export { initializeDatabase } from "./db/schema";

// NOTE: SqlJsAdapter is NOT exported here — it uses Node-only APIs (fs, Buffer).
// Scripts import it directly: import { SqlJsAdapter } from "./db/connection"
// The mobile app uses ExpoSqliteAdapter via the DataLayerProvider.

export { MuscleRepository } from "./repositories/MuscleRepository";
export { ExerciseRepository } from "./repositories/ExerciseRepository";
export { WorkoutRepository } from "./repositories/WorkoutRepository";
export { TemplateRepository } from "./repositories/TemplateRepository";
export { SettingsRepository } from "./repositories/SettingsRepository";
export { SimilarityRepository } from "./repositories/SimilarityRepository";

export { WorkoutService } from "./services/WorkoutService";
export { VisualizationService } from "./services/VisualizationService";
export { ExportService } from "./services/ExportService";
export { ImportService } from "./services/ImportService";
export { SeedService } from "./services/SeedService";
export { StrengthLogImportService } from "./services/StrengthLogImportService";
export { WorkoutImportService } from "./services/WorkoutImportService";
export type { WorkoutImportReport } from "./services/WorkoutImportService";
export type { StrengthLogImportReport } from "./services/StrengthLogImportService";
export type { ExerciseSeed, ExerciseSeedFile, EmbeddingSeedFile } from "./services/SeedService";
export * from "./domain/taxonomy";
export * from "./domain/stats";
export * from "./domain/assisted";
export * from "./domain/catalog";
export * from "./i18n/locales";
export * from "./i18n/normalize";
export * from "./i18n/format";
export * from "./i18n/translate";
export * from "./i18n/taxonomyNames";
export type { ExerciseTextPack, ExerciseText, CatalogSeedResult } from "./services/SeedService";
export type { RestoreReport, FileFormat } from "./services/BackupRestoreService";
export { BackupRestoreService } from "./services/BackupRestoreService";

// React provider: import directly from "./providers/DataLayerProvider" in your app.
// NOT exported here to keep this file Node-compatible for seed/test scripts.

import type { DatabaseAdapter } from "./types";
import { initializeDatabase } from "./db/schema";
import { MuscleRepository } from "./repositories/MuscleRepository";
import { ExerciseRepository } from "./repositories/ExerciseRepository";
import { WorkoutRepository } from "./repositories/WorkoutRepository";
import { TemplateRepository } from "./repositories/TemplateRepository";
import { SettingsRepository } from "./repositories/SettingsRepository";
import { SimilarityRepository } from "./repositories/SimilarityRepository";
import { WorkoutService } from "./services/WorkoutService";
import { VisualizationService } from "./services/VisualizationService";
import { ExportService } from "./services/ExportService";
import { ImportService } from "./services/ImportService";
import { SeedService } from "./services/SeedService";
import { StrengthLogImportService } from "./services/StrengthLogImportService";
import { WorkoutImportService } from "./services/WorkoutImportService";
import { BackupRestoreService } from "./services/BackupRestoreService";
import { LocaleRef } from "./i18n/localeRef";
import type { Locale } from "./i18n/locales";

export interface DataLayer {
  muscles: MuscleRepository;
  exercises: ExerciseRepository;
  workouts: WorkoutRepository;
  templates: TemplateRepository;
  settings: SettingsRepository;
  similarity: SimilarityRepository;
  workoutService: WorkoutService;
  visualization: VisualizationService;
  exportService: ExportService;
  importService: ImportService;
  seedService: SeedService;
  strengthLogImport: StrengthLogImportService;
  workoutImport: WorkoutImportService;
  /** Restore this app's own backups (JSON) and sets exports (CSV). */
  backupRestore: BackupRestoreService;
  /** Current content language (exercise names, muscle names, …). */
  readonly locale: Locale;
  /** Switch the content language; affects every subsequent read. */
  setLocale(locale: Locale): void;
}

export async function createDataLayer(db: DatabaseAdapter): Promise<DataLayer> {
  await initializeDatabase(db);

  const localeRef = new LocaleRef();
  const muscles = new MuscleRepository(db, localeRef);
  const exercises = new ExerciseRepository(db, localeRef);
  const workouts = new WorkoutRepository(db, localeRef);
  const templates = new TemplateRepository(db);
  const settings = new SettingsRepository(db);
  const similarity = new SimilarityRepository(db, localeRef);

  const workoutService = new WorkoutService(workouts, templates, exercises, settings);
  const visualization = new VisualizationService(db, localeRef);
  const exportService = new ExportService(exercises, workouts, templates, settings, muscles);
  const importService = new ImportService(exercises, templates);
  const seedService = new SeedService(db);
  const strengthLogImport = new StrengthLogImportService(db, exercises);
  const workoutImport = new WorkoutImportService(exercises, templates);
  const backupRestore = new BackupRestoreService(db, exercises, templates, settings);

  return {
    muscles, exercises, workouts, templates, settings, similarity,
    workoutService, visualization, exportService, importService, seedService, strengthLogImport, workoutImport, backupRestore,
    get locale() { return localeRef.current; },
    setLocale(locale: Locale) { localeRef.current = locale; },
  };
}
