# Architecture

## Overview

WeaknessAmnesia follows a **layered, local-first architecture**. All data lives in a SQLite database on-device. There is no backend, no network dependency at runtime, and no authentication.

```
┌─────────────────────────────────────────┐
│              React Native UI            │
│  screens/  ·  components/  ·  App.tsx   │
└────────────────┬────────────────────────┘
                 │ useDataLayer()
┌────────────────▼────────────────────────┐
│           DataLayerProvider             │
│   (React context — single init point)  │
└────────────────┬────────────────────────┘
                 │ dl.workouts / dl.exercises / ...
┌────────────────▼────────────────────────┐
│              DataLayer                  │
│   (factory created by createDataLayer)  │
│                                         │
│  repositories/          services/       │
│  ─────────────          ────────────    │
│  ExerciseRepository     WorkoutService  │
│  WorkoutRepository      VisualizationS  │
│  TemplateRepository     ExportService   │
│  MuscleRepository       ImportService   │
│  SettingsRepository     SeedService     │
│  SimilarityRepository   ...             │
└────────────────┬────────────────────────┘
                 │ execAsync / runAsync / getFirstAsync / getAllAsync
┌────────────────▼────────────────────────┐
│           DatabaseAdapter               │
│  (ExpoSqliteAdapter on device,          │
│   sql.js adapter for Node scripts)      │
└────────────────┬────────────────────────┘
                 │
┌────────────────▼────────────────────────┐
│         SQLite (expo-sqlite)            │
│         schema version 4                │
└─────────────────────────────────────────┘
```

---

## Layers

### 1. Database Adapter (`src/db/`)

`DatabaseAdapter` is a minimal interface with four async methods:

```typescript
interface DatabaseAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<void>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
}
```

Two implementations:
- **`expo-connection.ts`** — wraps `expo-sqlite` (used on device and Expo web)
- **`connection.ts`** — wraps `sql.js` (used in Node scripts like `npm run seed`)

The adapter is swapped at the `createDataLayer()` call site, so all business logic is database-agnostic.

### 2. Domain (`src/domain/`)

Pure TypeScript — no database, no React. Contains:

- **`taxonomy.ts`** — 13 muscle groups, 23 canonical muscles, 4 exercise types, 9 equipment values, all lookup maps
- **`stats.ts`** — volume calculation logic and matching SQL CASE builders (kept in sync via `test-stats.ts`)
- **`bodyMap.ts`** — maps canonical muscle IDs to `react-native-body-highlighter` SVG slugs
- **`setTypes.ts`** — metadata for the 5 set types (label, color, whether they count in stats)
- **`assisted.ts`** — name-pattern heuristic to auto-flag assisted exercises

Domain code is **imported by both the UI and the SQL builders**, which is how the app guarantees that the live workout summary (TypeScript) and the historical volume charts (SQL) always agree.

### 3. Repositories (`src/repositories/`)

One class per database entity. Responsibilities:
- Execute SQL queries against the adapter
- Hydrate raw DB rows into typed domain objects
- No business logic; no cross-repository calls

Hydration follows a **batch pattern** to avoid N+1 queries: for example, `ExerciseRepository.hydrateMany()` fetches all muscle junctions for a page of exercises in a single `IN (...)` query.

### 4. Services (`src/services/`)

Orchestration layer: coordinate multiple repositories, apply business rules, and handle side effects (notifications, file I/O). Services do not hold state — they are stateless classes that receive a `DataLayer` (or individual repos) in their constructor.

### 5. DataLayer (`src/index.ts`)

```typescript
export function createDataLayer(db: DatabaseAdapter): DataLayer
```

Constructs all repositories and services, wires them together, and returns a single object. The UI accesses everything through this one handle.

### 6. DataLayerProvider (`src/providers/DataLayerProvider.tsx`)

The only place the database is opened and the DataLayer is created. Initialization sequence:

1. Open the SQLite database
2. Run `initializeDatabase(db)` — creates tables, runs pending migrations
3. Create repositories + services → `DataLayer`
4. Resolve the language (Settings › Language, or the phone's) → `dl.setLocale()`
5. Run `SeedService.seedCatalogIfNeeded()` — installs/upgrades the catalog and its translations only when the bundled `catalogVersion` changed
6. Expose `DataLayer` and the i18n context (`useI18n()`) via React context
7. Seed embeddings in the background (non-blocking; ~2 s on first launch)

All screens call `useDataLayer()` to get the shared `DataLayer` instance and `useI18n()` for `t()` / `locale`. Repositories that return display text (exercises, muscles, summaries, similar exercises, heatmap) read the current language from a shared `LocaleRef`; see [Languages (i18n)](i18n.md).

---

## Navigation

`App.tsx` sets up two navigators:

```
Bottom Tabs
├── Home          → HomeScreen
├── Templates     → TemplatesScreen
└── Settings      → SettingsScreen

Stack (overlaid on top)
├── SearchExercise  → SearchExerciseScreen
├── ActiveWorkout   → ActiveWorkoutScreen
├── ExerciseDetail  → ExerciseDetailScreen
└── ExerciseEditor  → ExerciseEditorScreen
```

`ActiveWorkoutScreen` has two modes controlled by the `editWorkoutId` route param:
- **Live mode** (no param) — new or in-progress workout, clock ticking
- **Edit mode** (param set) — past completed workout, clock frozen, start time editable

---

## State Management

No Redux, no Zustand. Each screen manages its own state with `useState` / `useEffect` and calls the data layer directly. The `DataLayerProvider` context is the only global state.

The `ActiveWorkoutScreen` uses several patterns worth noting:
- **`pendingWritesRef`** — tracks in-flight text-box writes so that stats reads never race ahead of a half-saved set update
- **`restRemainingRef` / `restRunningRef`** — refs shadowing state, used in `setInterval` and `AppState` callbacks to avoid stale closures
- **`backgroundAtRef`** — records when the app went to background so the rest timer can be corrected on foreground return

---

## Platform Notes

- **Android only** — `app.json` lists `platforms: ["android", "web"]`; web is supported for development convenience but not a shipped target
- **No iOS** — app.json has no `ios` block; `expo run:ios` will not work without configuration
- **Native rebuild required** for new native modules — after adding `expo-notifications`, you must run `expo run:android`; Metro hot-reload is not sufficient
