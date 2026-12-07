<h1 align="center">WeaknessAmnesia</h1>

<p align="center">
  A free, open-source workout tracker for Android.<br>
  Log your sets fast, see which muscles you actually trained, and keep your data on your phone.
</p>

<p align="center">
  <a href="https://github.com/celery-2013/WeaknessAmnesia/releases/latest"><img alt="Download APK" src="https://img.shields.io/github/v/release/celery-2013/WeaknessAmnesia?label=download%20APK&color=f2645f"></a>
  <img alt="Platform: Android" src="https://img.shields.io/badge/platform-Android-1e2640">
  <img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-1e2640">
  <img alt="Languages: EN, ES, PT" src="https://img.shields.io/badge/languages-EN%20%C2%B7%20ES%20%C2%B7%20PT-1e2640">
</p>

<table align="center">
  <tr>
    <td align="center"><img src="docs/images/logging.gif" width="270" alt="Logging sets during a workout"></td>
    <td align="center"><img src="docs/images/heatmap.gif" width="270" alt="Muscle heatmap, front and back"></td>
  </tr>
  <tr>
    <td align="center"><b>Log a workout</b><br><sub>Tick sets off, the rest timer starts by itself</sub></td>
    <td align="center"><b>See what you trained</b><br><sub>Front and back muscle heatmap for any period</sub></td>
  </tr>
</table>

No account, no servers, no tracking. Everything lives in a SQLite database on
the phone, and your data moves in and out through files you control.

## Features

### Workout logging


- Weight and reps per set, pre-filled from the last time you did the exercise
- Warm-up, drop, failure and back-off sets, plus supersets
- Bodyweight, added-weight and assisted loads (pull-ups with a band count correctly)
- Rest timer that starts when you tick a set, with ±15 s buttons and a notification when rest is over
- Personal-record highlights with a window you choose (3, 6, 12 months, all time or since a date)
- Decimals always use a period; a typed comma is converted for you

### Muscle heatmap


- Every workout shows a live front/back muscle map with the muscles it worked
- The home screen heatmap covers the last 7, 14, 28 or 90 days, this year, the last 12 months or everything
- Volume, reps and time charts, for the whole body or one muscle group
- Choose whether warm-up sets and body weight count in your statistics

### 658 exercises, three languages

- Instructions, notes, primary and secondary muscles and similar exercises for every entry
- Create your own exercises, or your own version of a built-in one
- English, Español (Latinoamérica) and Português (Brasil), for the interface and the catalog
- Search ignores accents and also matches English names, and you can search by muscle

### Your data stays yours


- Full JSON backup and restore
- Sets CSV export and restore, ready for a spreadsheet
- Import your history from StrengthLog
- Share a single workout as a file; anyone can import it as a template
- Restoring twice is safe: anything already there is skipped

## Screenshots

<table align="center">
  <tr>
    <td align="center"><img src="docs/images/workout-logging.png" width="190" alt="Active workout"></td>
    <td align="center"><img src="docs/images/workout-summary.png" width="190" alt="Workout summary with muscle map"></td>
    <td align="center"><img src="docs/images/home-heatmap.png" width="190" alt="Home screen heatmap"></td>
    <td align="center"><img src="docs/images/your-data.png" width="190" alt="Backup, restore and import"></td>
  </tr>
  <tr>
    <td align="center"><sub>Logging sets</sub></td>
    <td align="center"><sub>Workout summary</sub></td>
    <td align="center"><sub>Muscles worked</sub></td>
    <td align="center"><sub>Backup and import</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/images/languages.png" width="420" alt="Language setting: English, Español (Latinoamérica), Português (Brasil)"></p>

## Install

1. Download the APK from the [latest release](https://github.com/celery-2013/WeaknessAmnesia/releases/latest).
2. Open it on your phone. If Android asks, allow your browser or file manager to install unknown apps.

Coming from StrengthLog? Export your data there, then use
**Settings › Your data › Import from StrengthLog (CSV)**.

## Building from source

Requirements: Node.js 18+ and npm.

```bash
npm install
npm test            # data-layer checks, no phone needed
npx expo start      # dev server; open it in a development build of the app
```

The app uses native modules (SQLite, notifications, localization), so it runs
in a development build or a release build, not in Expo Go.

To build an APK in the cloud with EAS:

```bash
npm install -g eas-cli
eas login
eas init            # first time only (in a fork, delete extra.eas.projectId and owner from app.json first)
eas build -p android --profile preview
```

The `preview` profile in `eas.json` produces an APK you can install directly.
[SETUP.md](SETUP.md) has the step-by-step version.

## Exercise catalog and translations

```
data/catalog/exercises.json          English catalog (source)
data/i18n/exercises.<locale>.json    translations, each with a hash of the English it came from
data/i18n/aliases.<locale>.json      extra search terms
        │  npm run build-seed   (validates everything)
        ▼
assets/seed/                         what the app bundles
```

- Edit English text in `data/catalog/exercises.json`, then run `npm run i18n-status` to see which translations went stale, and `npm run i18n-stamp` once they're updated.
- Exercise ids never change with language. Workouts, backups and shared files reference exercises by id.
- Catalog updates reach installed apps automatically without touching anyone's workouts.

Details: [docs/i18n.md](docs/i18n.md) and [docs/seed-data.md](docs/seed-data.md).

## Tests

| Command | What it checks |
|---|---|
| `npm run test-stats` | Volume and statistics rules, SQL vs TypeScript parity |
| `npm run test-features` | Workouts, templates, PRs, sharing, editing |
| `npm run test-i18n` | Search, name matching, exports, catalog upgrades, translation staleness |
| `npm run test-restore` | Backup and CSV restore against the synthetic data in `fixtures/` |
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

## License

[GPL-3.0](LICENSE)
