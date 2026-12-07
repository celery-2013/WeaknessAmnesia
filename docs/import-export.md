# Import / Export Flows

WeaknessAmnesia has no cloud backend. Data sharing between users happens through **file-based envelopes** — JSON files that can be sent via any channel (WhatsApp, email, AirDrop, etc.) and imported by another user. A CSV path also exists for interoperability with spreadsheets and the StrengthLog app.

---

## Export Formats

### 1. JSON Envelope (`ExportEnvelope`)

```typescript
interface ExportEnvelope {
  exportVersion: number;     // always 1
  exportedAt: string;        // ISO 8601
  appName: "WorkoutTracker";
  type: "full_backup" | "workouts" | "template" | "exercises";
  data: {
    settings?:  AppSettings;
    muscles?:   MuscleGroup[];
    exercises?: Exercise[];
    workouts?:  Workout[];
    templates?: WorkoutTemplate[];
  };
}
```

### 2. CSV (flat set rows)

One row per set. Useful for analysis in spreadsheets or external tools.

```
workoutId, workoutName, date, startedAt, finishedAt, groupType, groupOrder,
exerciseId, exerciseName, exerciseType, exerciseEquipment,
entryOrder, setOrder, setType, weight, weightUnit, loadModifier,
reps, durationSeconds, targetReps, rpe, rir, restSeconds,
completed, completedAt, primaryMuscles, secondaryMuscles
```

`primaryMuscles` and `secondaryMuscles` are semicolon-delimited lists of canonical muscle IDs. `exerciseName` is in the **app's current language** (for reading); `exerciseId` is the stable key. Numbers always use a period as decimal separator.

### Languages

JSON envelopes are **language-neutral**: catalog exercises are embedded with their canonical English text and resolved **by id** on import, so the receiving phone shows them in its own language. Name-based fallbacks (`WorkoutImportService`, StrengthLog CSV) match a name in **any** language, ignoring accents/case/punctuation (`ExerciseRepository.getByName`). See [Languages (i18n)](i18n.md#25-name-matching-for-imports).

---

## Export Flows

All exports are initiated from **Settings → Export**. The file is saved locally via `expo-file-system` and then shared with the native share dialog (`expo-sharing`).

```
User taps export
  └── ExportService builds the envelope / CSV
        └── expo-file-system writes file to cache directory
              └── expo-sharing opens native share sheet
                    └── User sends via email, WhatsApp, etc.
```

### Full Backup
```typescript
await dl.exportService.fullBackup()
// → ExportEnvelope { type: "full_backup", data: { settings, muscles, exercises, workouts, templates } }
```
Contains everything. Use this when migrating to a new device.

### Workout Export (date range)
```typescript
await dl.exportService.exportWorkouts(from: string, to: string)
// → ExportEnvelope { type: "workouts", data: { exercises, workouts } }
```
All workouts that started in `[from, to]`, plus the exercises referenced in those workouts.

### Workout Export (multi-select)
```typescript
await dl.exportService.exportWorkoutsByIds(ids: string[])
// → ExportEnvelope { type: "workouts", data: { exercises, workouts } }
```
Triggered from the carousel multi-select (long-press). Share specific sessions.

### Template Export
```typescript
await dl.exportService.exportTemplate(templateId: string)
// → ExportEnvelope { type: "template", data: { exercises, templates } }
```
A single template + all exercises it references. Ideal for sharing a training program.

### CSV Export
```typescript
const rows = await dl.exportService.toCsvRows(from?, to?)
const csv  = dl.exportService.csvRowsToString(rows)
```
Optional date range; omit for all history. The CSV is not an `ExportEnvelope` and cannot be re-imported as workouts — it is for read-only analysis.

---

## Import Flows

### Restoring your own backup (JSON or CSV)

```
Settings › Restore from backup → picks a file
  └── BackupRestoreService.detectFormat(text)
        ├── "backup-json"     → BackupRestoreService.restoreJson(envelope)
        ├── "sets-csv"        → BackupRestoreService.restoreCsv(text)
        └── "strengthlog-csv" → StrengthLogImportService.importCsv(text)
```

Workouts and all their sets come back (plus templates, your exercises and settings from a JSON backup). Restoring twice adds nothing. Rules: [BackupRestoreService](services/BackupRestoreService.md).

### Importing a shared JSON Envelope

The import path depends on the envelope `type`:

| Envelope type | Handler | Result |
|---|---|---|
| `"full_backup"` | `BackupRestoreService.restoreJson` | Restores workouts, templates, user exercises, settings |
| `"template"` | `ImportService.importEnvelope` | Adds template + exercises |
| `"exercises"` | `ImportService.importEnvelope` | Adds exercises only |
| `"workouts"` | `WorkoutImportService.importAsTemplates` | Converts workouts into reusable templates |

#### `ImportService.importEnvelope` — Exercise + Template Import

```
For each exercise in envelope.data.exercises:
  → Skip if exercise.id already in local DB (deduplication by ID)
  → INSERT INTO exercises + exercise_muscles

For each template in envelope.data.templates:
  → Assign a new local ID (avoids ID collision)
  → INSERT INTO templates + groups + entries + set_defaults
  → Mark source_type = "imported", record source_author + source_original_id
```

Returns: `{ exercisesImported: number, templatesImported: number }`

#### `WorkoutImportService.importAsTemplates` — Workout History → Templates

Used when a friend shares their workout history (`type = "workouts"`) and you want to use those sessions as training templates.

```
For each workout in envelope.data.workouts:
  → Resolve each exercise:
       1. Match by exercise.id in local DB  → reuse
       2. Match by exercise.name in local DB → reuse
       3. Not found → create as user exercise (is_user_created = 1)
  → Summarise performed sets into set_defaults:
       warmup_sets  = count of warmup sets in that entry
       working_sets = count of working sets
       target_reps  = average reps across working sets
       rest_seconds = modal rest_seconds from the entry
  → INSERT INTO templates (source_type = "imported")
```

Returns: `WorkoutImportReport { templatesCreated, exercisesCreated[], exercisesReused, warnings[] }`

---

## StrengthLog CSV Import

For users migrating from the StrengthLog app.

```
User taps Import StrengthLog CSV → picks .csv file
  └── StrengthLogImportService.importCsv(csvText)
        └── parseCsv() → rows[]
              └── group by (start timestamp, workout name) → sessions
                    └── for each session:
                          - resolve exercises (name match in en / es-419 / pt-BR,
                            accent-insensitive → create if missing; created
                            exercises get a note in the app language)
                          - determine load modifier from CSV columns:
                              weight present               → "total"
                              bodyweight + assistingWeight → "assisted"
                              bodyweight + extraWeight     → "added"
                              bodyweight only              → "bodyweight"
                          - determine set type:
                              warmup = true → "warmup"
                              fail   = true → "failure"
                              else         → "working"
                          - dedup by started_at (skip already-imported sessions)
                          - batch INSERT workouts + groups + entries + sets
```

Returns: `StrengthLogImportReport { sessionsImported, sessionsSkipped, setsImported, exercisesMatched, exercisesCreated[], warnings[] }`

Expected CSV columns from StrengthLog export:
```
workout, start, end, exercise, weight, bodyweight, extraWeight, assistingWeight,
reps, time, warmup, fail, checked, ...
```

---

## User-to-User Sharing Scenarios

| Scenario | Export type | Import handler |
|---|---|---|
| Move to a new phone | `full_backup` (or the sets CSV) | `BackupRestoreService` |
| Share a training program | `template` | `importEnvelope` |
| Share a specific session | `workouts` (multi-select) | `importAsTemplates` |
| Share your whole history for someone to use as templates | `workouts` (full range) | `importAsTemplates` |
| Analyse your data in Excel | CSV | Not imported — external use |
| Migrate from StrengthLog | StrengthLog CSV | `StrengthLogImportService` |

---

## Limitations

- **No exercise update on re-import**: if an exercise already exists by ID, the import skips it even if the definition changed.
- **Envelope version**: `exportVersion` is always `1`; there is no version compatibility logic — envelopes from future app versions may fail silently.
- **No conflict resolution UI**: duplicate detection is binary (skip or import); no merge / overwrite option.
- **The sets CSV carries less than a backup**: no notes, templates or settings. Use the JSON backup to move everything.
