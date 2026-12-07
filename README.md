# WeaknessAmnesia

A free, open-source workout tracker for Android. Local-first: everything lives
in a SQLite database on the phone, with no accounts, servers or tracking.
Data moves in and out through files you control: JSON backups, CSV exports and
StrengthLog imports.

## Features

- **Workout logging**: sets, reps and weight; warm-up, drop, failure and back-off sets; supersets; bodyweight, added-weight and assisted loads; rest timer with a notification when rest ends
- **658-exercise catalog** with instructions, notes, muscle map and similar exercises; create your own exercises or your own version of a built-in one
- **Three languages**: English, Español (Latinoamérica) and Português (Brasil), for both the interface and the catalog. The app follows the phone's language or a choice in Settings, and search ignores accents and also matches English names
- **History and stats**: volume, reps and time charts, a front/back muscle heatmap, personal-record detection with a configurable window
- **Templates**: save any workout as a template or start from a past session
- **Your data, portable**: full JSON backup and restore, sets CSV export and restore, StrengthLog CSV import, workouts shared as files

## Getting started

Requirements: Node.js 18+ and npm.

```bash
npm install
npm test            # data-layer checks (no phone needed)
npx expo start      # dev server; open it in a development build of the app
```

The app uses native modules (SQLite, notifications, localization), so it
runs in a development build or a release build, not in Expo Go.

### Building an APK in the cloud (EAS)

```bash
npm install -g eas-cli
eas login
eas init            # first time only (in a fork: first delete extra.eas.projectId from app.json)
eas build -p android --profile preview
```

The `preview` profile in `eas.json` produces an APK you can install directly.
`.easignore` keeps the upload small (the app only bundles `assets/seed/`).

## Exercise catalog and translations

```
data/catalog/exercises.json          English catalog (source)
data/i18n/exercises.<locale>.json    translations, each with a hash of the English it came from
data/i18n/aliases.<locale>.json      extra search terms
        │  npm run build-seed   (validates everything)
        ▼
assets/seed/                         what the app bundles
```

- Edit English text in `data/catalog/exercises.json`, then run `npm run i18n-status` to see exactly which translations went stale and `npm run i18n-stamp` once they're updated.
- Ids never change with language. Workouts, backups and shared files reference exercises by id.
- Catalog updates reach installed apps automatically, without touching anyone's workouts.

Details: [docs/i18n.md](docs/i18n.md) and [docs/seed-data.md](docs/seed-data.md).

## Tests

| Command | What it checks |
|---|---|
| `npm run test-stats` | Volume and statistics rules, SQL vs TypeScript parity |
| `npm run test-features` | Workouts, templates, PRs, sharing, editing |
| `npm run test-i18n` | Languages: search, name matching, exports, catalog upgrades, translation staleness |
| `npm run test-restore` | Backup/CSV restore against the synthetic data in `fixtures/` |
| `npm test` | All of the above |

`fixtures/` holds synthetic backups and CSVs (no real person's data) that
double as format examples.

## Project layout

```
App.tsx, screens/, components/   React Native UI
src/db/                          SQLite schema, migrations, adapters
src/domain/                      pure logic: taxonomy, statistics, set types
src/repositories/                one class per table group
src/services/                    seeding, export, restore, imports, visualization
src/i18n/                        languages, UI strings, formatting, search normalization
scripts/                         seed build, translation tools, tests
docs/                            developer documentation
```

Start with [docs/README.md](docs/README.md) for the architecture, database
schema, settings and import/export formats.

## Contributing

Issues and pull requests are welcome, especially:

- translation fixes and search aliases for your country's gym vocabulary (`data/i18n/`)
- corrections to exercise instructions or muscle mappings (`data/catalog/exercises.json`)

Run `npm run build-seed` and `npm test` before opening a pull request.
