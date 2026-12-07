# BackupRestoreService

> Restores the app's own exports: a full backup (JSON) or the sets CSV. Workouts and every set come back, plus templates, the user's own exercises and settings (JSON only).

`src/services/BackupRestoreService.ts`

---

## API

### `BackupRestoreService.detectFormat(text): FileFormat`

Looks at the content, not the file name:

| Result | Recognized by |
|---|---|
| `"backup-json"` | JSON object with `type` and `data` (an `ExportEnvelope`) |
| `"sets-csv"` | header has `workoutId, workoutName, startedAt, groupOrder, exerciseId, exerciseName, entryOrder, setOrder, setType, weight, reps` |
| `"strengthlog-csv"` | header has `workout, start, end, exercise` |
| `"unknown"` | anything else |

Settings › *Restore from backup* uses it so one button handles every format; a StrengthLog file is handed to `StrengthLogImportService`.

### `restoreJson(envelope, { settings? = true }): Promise<RestoreReport>`

Accepts `full_backup` and `workouts` envelopes (including ones from older app versions).

### `restoreCsv(text): Promise<RestoreReport>`

Rebuilds workouts from the sets CSV: rows are grouped by `workoutId`, then `groupOrder` → `entryOrder` → `setOrder`. The CSV has no notes, templates or settings, so those don't come back from it.

### `RestoreReport`

```ts
{ format, workoutsRestored, workoutsSkipped, workoutsInProgress, setsRestored,
  templatesRestored, templatesSkipped, exercisesCreated: string[],
  settingsRestored, language, warnings: string[] }
```

---

## Rules

- **Only completed workouts** are restored; unfinished ones are counted in `workoutsInProgress`.
- **Restoring twice is safe.** A workout is skipped when its id *or* its start time already exists. The start-time check also catches sessions that arrived through the StrengthLog import. Templates are skipped by id. A workout listed twice in one file is restored once.
- **Exercise resolution**, per referenced id:
  1. the same id exists here → use it;
  2. same name in any language (accent/case-insensitive) → use it. A user exercise only merges into another user exercise;
  3. otherwise create it as a **user** exercise, keeping the original id.

  The user's own exercises are restored even when nothing uses them. A catalog exercise this version doesn't ship (from an older backup) is recreated only if something references it; it never comes back flagged as catalog.
- Groups, entries and sets get fresh ids; workouts and templates keep theirs (that's what makes the duplicate check work next time).
- Unchecked sets stay unchecked (`completedAt: null`).
- **Settings** (JSON): profile, rest timer, display, statistics, workout preferences and language. A backup without a `language` key leaves the current language alone. When it has one, the screen applies it right away.
- One transaction per restore, batched multi-row inserts (a 366-workout / 8 000-set backup restores in well under a second on a laptop).

---

## Tests

`npm run test-restore` restores every fixture in `fixtures/` into an empty app and checks counts, idempotency, JSON ↔ CSV parity, export → restore round trips, and the edge cases listed in `fixtures/edge-cases/EXPECTED.md`.
