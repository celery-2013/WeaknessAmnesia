# StrengthLogImportService

> **What it does in one sentence**: Parses a StrengthLog CSV export and replays the sessions as native WeaknessAmnesia workouts, mapping load types and set types along the way.

`src/services/StrengthLogImportService.ts`

---

## Use case

Users migrating from the StrengthLog app can export their history as a CSV and import it here. The service reads each row, reconstructs the session structure, and inserts fully-formed workouts into the database — indistinguishable from sessions logged natively.

---

## Expected CSV format

StrengthLog's CSV export uses these columns (order matters):

```
workout, start, end, exercise, weight, bodyweight, extraWeight, assistingWeight,
reps, time, warmup, fail, checked, ...
```

- `start` / `end` — epoch milliseconds (> 1e12) or ISO timestamps
- `warmup` — `"true"` / `"false"` string
- `fail` — `"true"` / `"false"` string
- `weight`, `bodyweight`, `extraWeight`, `assistingWeight` — numeric, may be empty

---

## API

### `importCsv(csvText: string): Promise<StrengthLogImportReport>`

```typescript
interface StrengthLogImportReport {
  sessionsImported: number;
  sessionsSkipped: number;   // already-imported sessions (deduped by started_at)
  setsImported: number;
  exercisesMatched: number;  // resolved from local catalog
  exercisesCreated: string[];// names of exercises that had to be created
  warnings: string[];
}
```

**Pipeline:**

```
parseCsv(csvText)                    ← RFC-4180 parser (quoted fields, "" escapes)
  → rows: RawCsvRow[]

Group rows by (start timestamp, workout name)
  → sessions: Map<key, RawCsvRow[]>

For each session:
  1. Parse start/end timestamps
  2. Dedup: skip if a workout with the same started_at already exists in DB
  3. For each row (set):
       a. Resolve exercise by name (catalog match → create user exercise if missing)
       b. Determine load modifier:
            weight present only           → "total"
            bodyweight + assistingWeight  → "assisted"
            bodyweight + extraWeight      → "added"
            bodyweight only               → "bodyweight"
       c. Determine set type:
            warmup = "true"   → "warmup"
            fail   = "true"   → "failure"
            else              → "working"
       d. Map reps, weight, rest_seconds from CSV columns
  4. Batch INSERT:
       INSERT workout → groups → entries → sets
```

---

## Load Modifier Mapping

| CSV columns present | Modifier | Effective weight formula |
|---|---|---|
| `weight` | `total` | `weight` |
| `bodyweight` + `assistingWeight` | `assisted` | `max(bw − assistingWeight, 0)` |
| `bodyweight` + `extraWeight` | `added` | `bw + extraWeight` |
| `bodyweight` only | `bodyweight` | `bw` |

---

## Where it's used

`SettingsScreen` → Import → Import from StrengthLog → pick `.csv` file → read as text → `importCsv(text)`.

---

## Limitations & Known Issues

- **Column layout is assumed fixed**: no header validation. If StrengthLog changes its export format, the parser will silently produce wrong data.
- **Epoch timestamp handling**: timestamps are detected as `> 1e12` (milliseconds). Non-standard formats will fail.
- **No set ordering within an entry**: sets are inserted in CSV row order, which may not match the original order if StrengthLog exports are not row-ordered by set index.
- **Exercise name matching is case-insensitive but exact**: "Barbell Bench Press" and "Bench Press (Barbell)" will create two separate user exercises.

See [Known Issues](../known-issues.md) for more detail.
