# Test fixtures

Synthetic data for testing backup, restore and import. Nothing here belongs to
a real person: names, dates, ids and numbers are generated. Each folder holds
what the app itself exports, so the files double as format examples.

| Folder | Language | What it is |
|---|---|---|
| `shuffled/` | en | 23 workouts over ~6 months (Feb–Aug 2025): realistic session structure, varied exercises, warm-ups and drop sets |
| `random-pick/` | es-419 | 35 workouts (May–Aug 2025) with three user-created exercises (one a "my version" copy), a template and workout notes; Spanish names in the CSV |
| `synthetic-program/` | pt-BR | A 10-week push/pull/legs program (Sep–Nov 2025) with progression, deloads, supersets, cardio and two templates; plus `strengthlog.csv`, a StrengthLog export with English, Spanish and Portuguese exercise names |
| `edge-cases/` | es-419 | 12 small workouts covering every set type, load type, group type, decimals, pounds, unfinished sets, hidden exercises and tricky text; plus `legacy-backup.json` in an older format. See `EXPECTED.md` |

Every folder has:

- `backup.json`: a full backup, as written by Settings › Export full backup
- `sets.csv`: the sets export, as written by Settings › Export sets as CSV

`npm run test-restore` restores each one into an empty app and checks the
results (see `scripts/test-restore.ts`).
