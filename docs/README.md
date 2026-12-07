# WeaknessAmnesia — Developer Guide

A **local-first, offline-capable workout tracker** built with Expo + React Native + SQLite. Everything lives on-device: no accounts, no cloud sync, no backend. Data can be shared between users through file-based export/import envelopes.

---

## Feature Overview

| Feature | Description |
|---|---|
| **Workout Logging** | Live session with set-by-set tracking, rest timer, PR detection, muscle activation summary |
| **Exercise Catalog** | 658 pre-seeded exercises with muscle taxonomy, in English, Spanish (Latin America) and Portuguese (Brazil); user can create or fork custom exercises |
| **Languages** | English · Español (Latinoamérica) · Português (Brasil) — interface + catalog, follows the phone or a Settings choice; accent-insensitive search in your language + English ([i18n](i18n.md)) |
| **Templates** | Save any workout as a reusable blueprint; start sessions from templates |
| **Heatmap** | Front/back body map colored by muscle activation intensity across any time period |
| **Volume Charts** | Daily bar chart for volume, reps, or time — scoped to full body or a muscle group |
| **Stats Policy** | Toggle whether warmup sets count and whether bodyweight contributes to volume |
| **PR Detection** | Configurable lookback window (3 m / 6 m / 12 m / all time / custom date) |
| **Rest Timer** | Configurable defaults per set type; background-aware with system notification vibration |
| **Import / Export** | Full backup, per-period CSV, template sharing, StrengthLog CSV import |

---

## Project Tree

```
workout-tracker/
├── App.tsx                          Navigation root (bottom tabs + stack)
├── app.json                         Expo manifest (Android-only, package ID, plugins)
├── package.json                     Dependencies
├── tsconfig.json                    TypeScript config
│
├── screens/                         Full-screen React Native views
│   ├── HomeScreen.tsx               Dashboard: carousel, heatmap, volume chart
│   ├── ActiveWorkoutScreen.tsx      Live workout editor + rest timer
│   ├── ExerciseDetailScreen.tsx     Exercise profile, muscles, similar exercises
│   ├── ExerciseEditorScreen.tsx     Create / edit / fork exercises
│   ├── SearchExerciseScreen.tsx     Multi-criteria exercise search
│   ├── TemplatesScreen.tsx          Template library
│   └── SettingsScreen.tsx           Profile, rest timer, stats, import/export
│
├── components/                      Reusable UI pieces
│   ├── MuscleHeatmapView.tsx        Front/back body heatmap (history view)
│   ├── SummaryBody.tsx              Dual silhouettes for active workout summary
│   ├── VolumeChart.tsx              Daily bar chart
│   ├── SetTypeInfoModal.tsx         Explainer modal for set types
│   ├── PeriodSelector.tsx           Period dropdown (7 d → all time)
│   ├── NumberInput.tsx              Number field: period decimals, comma → period as you type
│   └── heatmap/MuscleMapper.ts      Heatmap aggregation utilities
│
├── src/
│   ├── types.ts                     Central TypeScript interfaces (single source of truth)
│   ├── index.ts                     DataLayer factory + public API
│   │
│   ├── db/
│   │   ├── schema.ts                DDL, indexes, taxonomy seed, migrations (v1→v5)
│   │   ├── connection.ts            sql.js adapter (Node scripts)
│   │   ├── expo-connection.ts       Expo SQLite adapter (mobile + web)
│   │   └── batch.ts                 Chunked multi-row inserts
│   │
│   ├── domain/                      Pure business logic — no DB, no React
│   │   ├── taxonomy.ts              13 muscle groups, 23 muscles, 4 exercise types, 9 equipment
│   │   ├── stats.ts                 Volume calculation + SQL builders (TypeScript ↔ SQL parity)
│   │   ├── bodyMap.ts               Muscle ID → body-highlighter slug mapping
│   │   ├── setTypes.ts              5 set type definitions + cycling logic
│   │   ├── catalog.ts               Hidden (deprecated) catalog entries
│   │   └── assisted.ts              Heuristic for detecting assistance-based exercises
│   │
│   ├── repositories/                Thin DB wrappers — one class per entity
│   │   ├── ExerciseRepository.ts    CRUD + multi-criteria search
│   │   ├── WorkoutRepository.ts     Nested CRUD (groups → entries → sets)
│   │   ├── TemplateRepository.ts    Template CRUD + hydration
│   │   ├── MuscleRepository.ts      Read-only muscle taxonomy
│   │   ├── SettingsRepository.ts    JSON settings (merge with defaults)
│   │   └── SimilarityRepository.ts  Embedding-based exercise similarity
│   │
│   ├── services/                    Orchestration + cross-repo logic
│   │   ├── WorkoutService.ts        Prefill, PR detection, stats policy resolution
│   │   ├── VisualizationService.ts  Heatmap + volume-over-time SQL queries
│   │   ├── ExportService.ts         Full backup, workout export, CSV flatten
│   │   ├── BackupRestoreService.ts  Restore own backups (JSON) and sets CSV, incl. workouts
│   │   ├── ImportService.ts         Shared exercises/templates envelope import
│   │   ├── WorkoutImportService.ts  Convert shared workouts → templates
│   │   ├── StrengthLogImportService.ts  StrengthLog CSV → workouts
│   │   └── SeedService.ts           Catalog install/upgrade (content-versioned)
│   │
│   ├── i18n/                        Languages — plain TS, shared by UI, data layer, scripts
│   │   ├── locales.ts               en / es-419 / pt-BR, phone-language mapping
│   │   ├── strings/{en,es-419,pt-BR}.ts  Typed UI dictionaries
│   │   ├── translate.ts             t(), plurals, interpolation
│   │   ├── taxonomyNames.ts         Localized muscle/group/type/equipment names + muscle search
│   │   ├── normalize.ts             Accent/case folding for search and name matching
│   │   ├── format.ts                Numbers (period decimals, thin-space thousands), dates
│   │   └── localeRef.ts             Data layer's current language
│   │
│   ├── providers/
│   │   ├── DataLayerProvider.tsx    React context: DB init → language → catalog seed/upgrade
│   │   └── I18nProvider.tsx         useI18n(): locale, t, setPreference
│   │
│   ├── ui/
│   │   └── theme.ts                 Dark color palette, period definitions
│   │
│   └── utils/
│       ├── id.ts                    Nanoid-style ID generator
│       ├── base64.ts                Base64 ↔ Float32Array for embedding blobs
│       ├── csv.ts                   CSV parser (imports and restore)
│       └── restNotification.ts      Expo Notifications wrapper for rest timer
│
├── assets/seed/
│   ├── exercises.seed.json          658 exercises + English text + catalogVersion (bundled)
│   ├── exercises.text.es-419.json   Spanish text pack (bundled)
│   └── exercises.text.pt-BR.json    Portuguese text pack (bundled)
│
├── data/
│   ├── catalog/exercises.json       English catalog source (not bundled)
│   └── i18n/                        Translations (+srcHash) and search aliases
│
├── fixtures/                        Synthetic backups/CSVs for restore tests and format examples
│
├── scripts/
│   ├── build-seed.ts                data/ → validated seed assets
│   ├── i18n-status.ts               Stale / missing translations (srcHash)
│   ├── i18n-stamp.ts                Mark reviewed translations current
│   ├── test-i18n.ts                 Multi-language checks on the real catalog
│   ├── test-restore.ts              Backup/CSV restore checks against fixtures/
│   ├── seed.ts                      Populate laptop DB from seed assets
│   ├── test-stats.ts                Verify stats policy + SQL/TS parity
│   ├── test-run.ts                  Create sample workout (manual QA)
│   └── test-features.ts             Feature-specific tests
│
└── docs/                            ← You are here
    ├── README.md                    This file
    ├── architecture.md              Data layer, provider pattern, init flow
    ├── database.md                  Schema tables, relationships, migrations
    ├── seed-data.md                 Seed pipeline: source → build → load
    ├── i18n.md                      Languages: catalog model, search, srcHash workflow, UI strings
    ├── domain.md                    Stats policy, color coding, taxonomy, body map
    ├── settings.md                  All user-facing settings explained
    ├── import-export.md             Export/import flows and user-to-user sharing
    ├── known-issues.md              Technical debt and improvement suggestions
    └── services/
        ├── WorkoutService.md
        ├── VisualizationService.md
        ├── ExportService.md
        ├── BackupRestoreService.md
        ├── ImportService.md
        ├── WorkoutImportService.md
        ├── StrengthLogImportService.md
        └── SeedService.md
```

---

## Services at a Glance

Each service lives in `src/services/` and has its own detailed doc in `docs/services/`.

| Service | One-liner | Doc |
|---|---|---|
| **WorkoutService** | Decides what to pre-fill for a new set and whether that set is a PR | [→](services/WorkoutService.md) |
| **VisualizationService** | Runs the SQL queries that power the heatmap and volume charts | [→](services/VisualizationService.md) |
| **ExportService** | Packages workouts, templates, and settings into shareable JSON or CSV | [→](services/ExportService.md) |
| **BackupRestoreService** | Restores this app's own backups (JSON) and sets exports (CSV), workouts included; detects the file type | [→](services/BackupRestoreService.md) |
| **ImportService** | Merges shared exercises/templates from a JSON envelope | [→](services/ImportService.md) |
| **WorkoutImportService** | Converts another user's shared workout history into reusable templates | [→](services/WorkoutImportService.md) |
| **StrengthLogImportService** | Parses a StrengthLog CSV export and replays it as native workouts | [→](services/StrengthLogImportService.md) |
| **SeedService** | Installs / upgrades the 658-exercise catalog and its translations (content-versioned) | [→](services/SeedService.md) |

---

## Quick-start for New Developers

```bash
# Install dependencies
cd workout-tracker
npm install

# Run on Android (requires connected device / emulator)
expo run:android

# Populate a local test database (Node only)
npm run seed

# Verify stats calculations and SQL/TypeScript parity
npm run test-stats

# Regenerate bundled seed assets from the source dataset + data/i18n
npm run build-seed

# Multi-language checks (search, matching, exports, upgrades, srcHash)
npm run test-i18n

# Which translations need updating after an English edit
npm run i18n-status
```

> **Native rebuild required** after adding native modules (e.g. `expo-notifications` was added for background rest timer vibration). Run `expo run:android` — Metro hot-reload is not enough.

---

## Further Reading

- [Architecture & Data Layer](architecture.md)
- [Database Schema](database.md)
- [Seed Data Pipeline](seed-data.md)
- [Languages (i18n)](i18n.md) — includes the srcHash translation workflow
- [Domain Logic](domain.md) — stats policy, color coding, set types
- [Settings Reference](settings.md)
- [Import / Export Flows](import-export.md)
- [Known Issues & Improvements](known-issues.md)
