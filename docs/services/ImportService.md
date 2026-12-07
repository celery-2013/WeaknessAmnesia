# ImportService

> **What it does in one sentence**: Merges exercises and templates from a JSON envelope (exported by another WeaknessAmnesia user) into your local database, skipping anything you already have.

`src/services/ImportService.ts`

---

## When to use this service

`ImportService.importEnvelope` handles three envelope types:
- `"full_backup"` — restoring a complete backup
- `"template"` — receiving a training program from a friend
- `"exercises"` — adding exercises from an external catalog

For envelopes of type `"workouts"`, use `WorkoutImportService.importAsTemplates()` instead — those are designed to convert another user's workout history into templates you can start from.

---

## API

### `importEnvelope(envelope: ExportEnvelope): Promise<{ exercisesImported: number, templatesImported: number }>`

**Exercise import:**

```
For each exercise in envelope.data.exercises:
  1. Check if exercise.id already exists in the local DB
  2. If yes → skip (deduplication by ID, not name)
  3. If no  → INSERT INTO exercises
              INSERT INTO exercise_muscles (primary + secondary)
```

> Deduplication is by **ID** (the slugified exercise name). If both users have "Bench Press" with the same ID, the import skips it. If the local version has been forked (different `derived_from`), the original catalog entry is still skipped.

**Template import:**

```
For each template in envelope.data.templates:
  1. Generate a new local ID (avoids collision with existing templates)
  2. Record provenance: source_type = "imported", source_author, source_original_id, source_imported_at
  3. INSERT INTO templates
  4. For each group → INSERT INTO exercise_groups
  5. For each entry → INSERT INTO exercise_entries
  6. For each set_defaults → INSERT INTO set_defaults
```

Templates always get a new local ID so you can import the same template from multiple sources without conflict.

---

## Where it's used

`SettingsScreen` → Import → pick JSON file → read envelope → call `importEnvelope`.

The screen shows the import report (counts of exercises and templates created) as feedback to the user.

---

## Notes

- Exercises are processed before templates, so templates that reference newly-imported exercises always resolve correctly
- If `envelope.data.settings` is present (full backup), settings are **not** automatically applied — the user must confirm before overwriting their profile, rest timer, etc.
- There is no "update if changed" option: if an exercise exists by ID, the import always skips it. To force-update an exercise, delete the local version first.
