# Known Issues & Improvement Points

This document captures technical debt, known limitations, and concrete improvement ideas. Items are roughly ordered by impact.

---

## Schema & Migrations

**Destructive migrations (v2, v3)**
Past schema versions used `DROP + recreate` instead of `ALTER TABLE`. This was acceptable pre-release but must never be repeated once users have real workout history. All future migrations must be non-destructive: add columns with defaults, create new tables, and backfill data explicitly.

**Export format has no version compatibility**
`ExportEnvelope.exportVersion` is hardcoded to `1`. If the schema evolves and the data shape changes, old exports will fail to import silently. Add a compatibility check and migration path in `ImportService`.

---

## Data Integrity

**No soft deletes**
Deleting a workout, template, or exercise is permanent. There is no undo, no recycle bin, no archive. Consider adding an `is_deleted` flag and a grace period before permanent removal.

**Exercise update on re-import is skipped**
`BackupRestoreService` and `ImportService` deduplicate exercises by ID. If an exercise definition changes and a user re-imports, the updated definition is ignored. Add an "update if newer" option or a force-overwrite flag.

**User-created exercise muscles are not validated**
`ExerciseRepository.create()` accepts any muscle IDs in `primaryMuscles` / `secondaryMuscles` without checking against the canonical `MUSCLES` list. An invalid ID will be inserted into `exercise_muscles` and then silently ignored by the body map.

---

## Statistics & Calculations

**Heatmap intensity thresholds are hardcoded**
The Light / Moderate / Heavy boundaries (6 sets, 12 sets in `MuscleHeatmapView`; weight 3, 6 in `musclesToBodyData`) are magic numbers embedded in code. Consider making them configurable in Settings, or at least defining them as named constants.

**Time estimation in heatmap is approximate**
`VisualizationService.getHeatmapData()` estimates time per entry as `(max(completed_at) − min(completed_at)) * 86400 + 45 seconds`. If all sets were completed at the same timestamp, this collapses to 45 seconds flat. A more accurate model would track rest time between sets.

**Volume-over-time queries are JOIN-heavy**
`VisualizationService.getVolumeOverTime()` uses multi-table JOINs with inline CASE expressions on every call. For large databases (many years of history), this may become slow. Consider indexed views or a dedicated summary table updated on workout completion.

---

## Rest Timer

**Timer state does not survive a crash**
The `AppState` listener handles graceful backgrounding (app minimised or screen off). But if the app is force-killed, the rest timer state is lost — the user returns to a stopped timer at the default duration. Persisting `restStartTimestamp` + `restDuration` to the database (cleared on completion) would allow accurate recovery.

**Pause + background is imprecise**
If the user pauses the rest timer and then backgrounds the app, `backgroundAtRef` still records the background time and will subtract it from the (paused) remaining time on return. This is harmless but could display a slightly wrong remaining time. Track "paused at" separately to avoid this.

---

## Exercise Catalog & Similarity

**No embeddings are shipped**
The previous vectors were computed from older exercise text and were removed. Similar-exercise links are precomputed in the catalog and keep working. If semantic search is added, the vectors must be recomputed from the current text, and the model must be multilingual, because queries arrive in Spanish and Portuguese too.

**Search aliases are still empty**
`data/i18n/aliases.*.json` exist but hold no entries yet (see [i18n §5](i18n.md#5-aliases)).

**Muscle-activation similarity is not implemented**
`exercise_similars.method` supports `"muscle_activation"` but `SimilarityRepository` only populates `"embedding"` records. A muscle-overlap similarity score would be useful and cheap to compute locally.

**Similar exercises are not filtered by user preference**
`ExerciseDetailScreen` shows the top similar exercises regardless of equipment or muscle group. A "similar by muscles" vs "similar by movement pattern" toggle would be useful.

---

## UI & UX

**Exercise media is not displayed**
`Exercise.media` (images and video URL) is stored in the database but never rendered in any screen. The `ExerciseDetailScreen` shows instructions and muscles but no media.

**Multi-select on the carousel is limited**
Long-press enters multi-select mode, but the only actions are Export and Delete. Adding "Save as template" or "Duplicate" would make bulk operations more useful.

**No search for workouts in history**
`WorkoutRepository.searchWorkouts()` exists but is not wired to any UI. Users can't search their history by exercise name or date.

**No concurrent workout support**
The app enforces one `in_progress` workout at a time (UI only — the DB has no constraint). Supporting multiple concurrent sessions (e.g. morning + evening) would require a workout selector on the Home screen.

---

## Performance

**Set resequencing on delete is per-set**
`WorkoutRepository.removeSet()` resequences all remaining sets in an entry after deletion. For entries with many sets, this is a loop of individual `UPDATE` statements. A single `UPDATE ... WHERE order_index > ?` with a batch decrement would be faster.

**Exercise search loads all results**
`ExerciseRepository.search()` returns all matching rows. For the full catalog, this is ~658 rows max, which is fine. But if the user creates many exercises, paginating the results would be worth adding.

**Settings merge is duplicated**
Every method in `SettingsRepository` (e.g. `getAll`, `get`, `updateUser`) merges DB rows with hardcoded defaults independently. Centralising the merge into a single `applyDefaults(raw)` helper would reduce duplication.

---

## Developer Experience

**No automated UI tests**
`test-stats.ts` verifies domain logic and SQL/TypeScript parity, but there are no component tests or end-to-end tests. Adding at least smoke tests for the critical paths (start workout → complete set → finish workout → verify history) would catch regressions.

**StrengthLog import has no column layout validation**
`StrengthLogImportService` assumes a fixed column order/names. A malformed or differently-versioned StrengthLog export will produce wrong data rather than a clear error message.

**Web preview quirks (dev only)**
The web build (sql.js + localStorage) persists the whole database after every statement and can exceed the ~5 MB localStorage quota once embeddings load — it then keeps working in memory only. React Native Web also gives text inputs a 20-character intrinsic width, so number fields in Settings look wider than on a phone. Neither affects Android.

**Scripts use sql.js (Node), device uses expo-sqlite**
The two adapters are kept in sync manually. If a SQLite pragma or feature behaves differently between the two, scripts may produce different results than the device. Test scripts on a real device build when in doubt.
