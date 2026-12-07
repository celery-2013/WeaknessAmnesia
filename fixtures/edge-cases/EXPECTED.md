# Fixture set: edge-cases

Synthetic data for testing backup/restore. All dates are in November 2025 and
all ids are generated. Regenerating produces byte-identical files (ids use a
seeded random source, and `exportedAt` is fixed).

## Files

### backup.json
A `full_backup` envelope (`exportVersion` 1) built with `ExportService.fullBackup()`.

- 13 workouts: 12 `completed` and 1 `in_progress`
  ("Hombros (en curso)", id `mik8olc03m_9y1uyevl`, `finishedAt: null`, 2 sets).
- 65 sets across the 12 completed workouts: 62 with `completed: true` and 3 with `completed: false`.
- Every `setType` (working, warmup, drop, failure, backoff) and every
  `loadModifier` (total, added +15 on Bar Dip, assisted on Assisted Pull-Up and
  Assisted Dip, bodyweight with weight 0).
- Duration sets with `reps: null` on plank, rowing machine, running and the mobility drills.
  The plank and mobility sets also have `weight: 0`.
- Decimal values (72.5, 1.25, 102.75, RPE 8.5, RIR 1.5), a 300 kg set, two sets in `lb`.
- Group types: one `superset` and one `circuit`, each with 2 entries and a `config`. All other groups are `standard`.
- Workout names with commas, a semicolon, accents and an emoji. Workout notes
  that contain a comma, double quotes and a newline (`Push + dips`). An entry
  note on the "Prensa unilateral" entry.
- 25 embedded exercises:
  - 3 user-created exercises:
    - `Prensa unilateral (máquina vieja)`
    - `Elevação pélvica com pausa`
    - `Bench Press (my version)`, with `derivedFromId: "bench-press"`
  - 22 catalog exercises, referenced by id. One of them is the hidden catalog
    exercise `running-deprecated-not-in-use` (`isHidden: true`, no muscles),
    which the completed workout "Easy run" uses.
- 2 templates:
  - "Pierna, plantilla", which uses the user exercise `Prensa unilateral`
  - "Brazos y hombros", which includes the superset group
- Settings that differ from the defaults: `bodyweightKg` 68.5,
  `countWarmupSets` true, `countBodyweightVolume` false, `prLookback` "6m",
  `restTimer.defaultWorkingSeconds` 150 and `language` "es-419".
  The user `name` is "" and `gender` is "unspecified".

### sets.csv
Built with `ExportService.toCsvRows()` and `csvRowsToString()`.
- 65 data rows plus the header, with 27 columns. Each row is one set from a completed workout.
- It has no rows for the in-progress workout. `toCsvRows` skips every workout whose status is not `completed`.
- `exerciseName` is in es-419 because the data layer's locale was set to match the language setting.
  For example, the hidden exercise appears as `"Correr (obsoleto, no en uso)"`, which is quoted.
- The CSV has no notes column, so the multi-line workout note does not appear in it.
  The only quoted fields are names that contain a comma.
- There is no trailing newline, which matches `csvRowsToString` output.

### legacy-backup.json
`backup.json` edited by hand to look like an export from an older version:
- `settings.language` is absent.
- Extra catalog-flagged exercise `retired-cable-crossover-low`
  ("Low Cable Crossover (Retired)", strength, cables, primary chest), which the
  current catalog does not have. "Upper; heavy" uses it in a new group with 2 completed sets.
- Extra catalog-flagged exercise `retired-unused-stretch`, also not in the
  catalog. No workout or template references it.
- Workout "Glute day" (id `mik8olc01u_e3go10gj`) appears twice with the same id and the same content.
- Everything else is the same as in backup.json, including the in-progress workout.

## Expected result of a restore into an EMPTY app (catalog seeded, no user data)

| | backup.json | legacy-backup.json |
|---|---|---|
| Completed workouts created | 12 | 12 |
| Sets created | 65 (62 checked, 3 unchecked) | 67 (64 checked, 3 unchecked) |
| User exercises created | 3 | 4 (the 3 below plus `retired-cable-crossover-low`) |
| Templates created | 2 | 2 |
| Settings `language` | "es-419" (applied) | absent, so the current language setting is left unchanged |

Records that a restore must skip:
- The in-progress workout `mik8olc03m_9y1uyevl` and its 2 sets, in both files.
- In legacy-backup.json, the second copy of `mik8olc01u_e3go10gj`. Creating it twice would give 13 workouts and 71 sets.
- In legacy-backup.json, `retired-unused-stretch`. It is referenced by nothing, so the restore should not create it.

Other expectations:
- `retired-cable-crossover-low` is unknown to the current catalog. The restore
  must recreate it as a user exercise (`isUserCreated: true`) so that the
  "Upper; heavy" workout still resolves.
- The 22 catalog exercises resolve by id to the seeded catalog, so no
  duplicate rows should appear. This includes the hidden `running-deprecated-not-in-use`.
  "Easy run" stays linked to it, and it stays hidden from search.
- `Bench Press (my version)` keeps `derivedFromId: "bench-press"`.
- Sets with `completed: false` inside completed workouts are restored as they are,
  with `completedAt: null`. They are not dropped and they are not marked complete.
- Values round-trip exactly:
  - group order, entry order and set order
  - decimals and `weightUnit: "lb"`
  - `reps: null` and `durationSeconds`
  - the superset and circuit `config`
  - the notes with the quote, comma and newline
