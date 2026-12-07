# WorkoutImportService

> **What it does in one sentence**: Converts another user's shared workout history into reusable templates in your local library, intelligently resolving exercise references along the way.

`src/services/WorkoutImportService.ts`

---

## Use case

When a friend shares their workout history (a `"workouts"` envelope), you don't want those sessions added to your history as if you'd done them. Instead, you want to use their sessions as **training blueprints** — templates you can start a fresh workout from.

That's what `WorkoutImportService` does: it takes a workout, summarises the sets into prescriptions, and creates a template.

---

## API

### `importAsTemplates(envelope: ExportEnvelope): Promise<WorkoutImportReport>`

```typescript
interface WorkoutImportReport {
  templatesCreated: number;
  exercisesCreated: string[];   // names of exercises that had to be created
  exercisesReused: number;      // exercises matched from local DB
  warnings: string[];           // non-fatal issues (e.g. unknown exercise name)
}
```

**For each workout in `envelope.data.workouts`:**

**Step 1 — Exercise resolution** (for each exercise referenced in the workout):
```
1. Match by exercise.id in local DB   → reuse local exercise
2. Match by exercise.name (case-insensitive) → reuse local exercise
3. Not found → create as user exercise (is_user_created = true)
              using the definition embedded in the envelope
```

**Step 2 — Summarise performed sets into template defaults:**

For each exercise entry, scan the sets and compute:

| Default | How it's computed |
|---|---|
| `warmup_sets` | Count of sets with `set_type = "warmup"` |
| `working_sets` | Count of sets with `set_type = "working"` |
| `target_reps` | Average reps across working sets (rounded) |
| `rest_seconds` | Most frequent `rest_seconds` value across the entry |

**Step 3 — Create template:**

```
INSERT INTO templates (
  name = workout.name,
  source_type = "imported",
  source_author = envelope's author hint,
  source_original_id = workout.id,
  source_imported_at = now
)
INSERT groups + entries + set_defaults
```

---

## Where it's used

`SettingsScreen` → Import → pick `"workouts"` envelope → detect type → call `importAsTemplates`.

After import, the created templates appear in `TemplatesScreen` under the user's template library, marked as imported (you can see the source in the template metadata).

---

## Notes

- **Warm-up count is preserved** so the template replicates the original warm-up structure
- **Working set count** tells the recipient "your friend did 4 sets of this exercise" — a useful prescription
- **Target reps** is averaged across sets in that entry, giving a representative rep target
- If an exercise can't be resolved at all (no ID match, no name match, not enough definition in the envelope), a warning is emitted and the entry is skipped
- Created exercises are flagged `is_user_created = true` and are not modified by future seed updates
