# ExportService

> **What it does in one sentence**: Packages workouts, templates, exercises, and settings into shareable JSON envelopes or a flat CSV, ready to send to another user or save as a backup.

`src/services/ExportService.ts`

---

## Export Types

| Method | Envelope type | Contains |
|---|---|---|
| `fullBackup()` | `full_backup` | Settings + all exercises + all workouts + all templates |
| `exportWorkouts(from, to)` | `workouts` | Workouts in date range + referenced exercises |
| `exportWorkoutsByIds(ids)` | `workouts` | Specific workouts (carousel multi-select) + referenced exercises |
| `exportTemplate(templateId)` | `template` | One template + exercises it references |
| `toCsvRows(from?, to?)` | *(not an envelope)* | Flat set rows for spreadsheet analysis |

---

## The Export Envelope

All JSON exports share the same wrapper:

```typescript
interface ExportEnvelope {
  exportVersion: number;   // always 1
  exportedAt: string;      // ISO 8601
  appName: "WorkoutTracker";
  type: ExportType;
  data: {
    settings?:  AppSettings;
    muscles?:   MuscleGroup[];
    exercises?: Exercise[];
    workouts?:  Workout[];
    templates?: WorkoutTemplate[];
  };
}
```

The consumer (`ImportService` / `WorkoutImportService`) reads `type` to decide how to handle the payload.

---

## Method Details

### `fullBackup(): Promise<ExportEnvelope>`

The "move to a new device" export. Fetches everything from the database:

```
settings.getAll()
muscles.getAllGroups()
exercises.getAll()
workouts.getAll()  (fully hydrated — groups → entries → sets)
templates.getAll() (fully hydrated)
```

### `exportWorkouts(from: string, to: string): Promise<ExportEnvelope>`

Workouts started within `[from, to]` (ISO 8601 strings). Also fetches all exercises referenced by those workouts, so the recipient can import the sessions even if they don't have those exercises yet.

### `exportWorkoutsByIds(ids: string[]): Promise<ExportEnvelope>`

Same as above but for a specific list of workout IDs. Triggered by the carousel multi-select on `HomeScreen`.

### `exportTemplate(templateId: string): Promise<ExportEnvelope>`

A single template. Fetches the template + all exercises referenced in its groups. The recipient can import this directly and start workouts from it.

### `toCsvRows(from?: string, to?: string): Promise<CsvSetRow[]>`

Flattens all completed sets into one row per set. Optional date range; omit for all history.

```typescript
interface CsvSetRow {
  workoutId: string;
  workoutName: string;
  date: string;               // YYYY-MM-DD
  startedAt: string;
  finishedAt: string;
  groupType: string;
  groupOrder: number;
  exerciseId: string;
  exerciseName: string;
  exerciseType: string;
  exerciseEquipment: string;
  entryOrder: number;
  setOrder: number;
  setType: string;
  weight: number;
  weightUnit: string;
  loadModifier: string;
  reps: number | null;
  durationSeconds: number | null;
  targetReps: number | null;
  rpe: number | null;
  rir: number | null;
  restSeconds: number;
  completed: boolean;
  completedAt: string | null;
  primaryMuscles: string;     // semicolon-delimited muscle IDs
  secondaryMuscles: string;
}
```

### `csvRowsToString(rows: CsvSetRow[]): string`

Converts the row objects to a CSV string with proper RFC-4180 quoting (commas and double-quotes in values are handled correctly).

---

## Where it's used

`SettingsScreen` calls these methods in response to user taps. The resulting JSON/CSV is written to a temporary file via `expo-file-system` and then opened in the native share dialog via `expo-sharing`, allowing the user to send it via any installed app.

---

## Notes

- Exercises are always included alongside workouts/templates so the recipient can import the data even if they have a different exercise catalog
- The `muscles` field in `full_backup` is included for reference but is not needed for import (the taxonomy is hard-coded in `domain/taxonomy.ts`)
- CSV export is **one-way** — it cannot be re-imported into the app; use a JSON envelope for round-trips
