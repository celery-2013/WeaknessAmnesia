// ============================================================================
// Workout Tracker — SQLite Schema (v5)
//
// v5 changes (destructive rebuild — pre-release policy):
//   - exercise_texts: per-language catalog text (es-419, pt-BR). The
//     exercises row itself stays language-neutral: its name/instructions/notes
//     are canonical English for catalog rows, the user's own text for user rows
//   - exercises.name_key / search_key (and the same on exercise_texts): accent-
//     and case-folded copies used for matching and search (see i18n/normalize)
//   - exercises.is_hidden: kept for import matching, never offered in search
//   - catalog upgrades are content-versioned (schema_meta.catalog_version)
//
// v4: exercises.derived_from (non-destructive).
//
// v3 changes:
//   - exercises.is_assisted flags aid-based exercises (band/machine
//     assistance); values ship in the seed asset via the domain/assisted.ts
//     heuristic, and upgrades rebuild destructively (pre-release policy)
//
// v2 changes:
//   - exercises.type is now a category (strength/cardio/mobility/other)
//   - exercises.equipment is a single canonical value (was JSON array)
//   - exercises.notes is plain text (was JSON array)
//   - exercise_similars carries a similarity score and a method column,
//     so future muscle-activation-based similarity coexists with the
//     precomputed embedding similarity
//   - exercise_embeddings stores 384-dim vectors as BLOBs for future
//     on-device semantic search
//   - muscle taxonomy: 13 groups (matches the classified dataset)
// ============================================================================

import type { DatabaseAdapter } from "../types";
import { MUSCLES, MUSCLE_GROUPS } from "../domain/taxonomy";

export const SCHEMA_VERSION = 5;

export const CREATE_TABLES = `

CREATE TABLE IF NOT EXISTS muscle_groups (
  id      TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  region  TEXT NOT NULL CHECK (region IN ('upper', 'core', 'lower'))
);

CREATE TABLE IF NOT EXISTS muscles (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  muscle_group_id TEXT NOT NULL REFERENCES muscle_groups(id)
);

CREATE TABLE IF NOT EXISTS exercises (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  type            TEXT NOT NULL DEFAULT 'other' CHECK (type IN (
                    'strength','cardio','mobility','other'
                  )),
  equipment       TEXT NOT NULL DEFAULT 'other' CHECK (equipment IN (
                    'bodyweight','barbells','dumbbells','kettlebells',
                    'machines','cables','bands','free-weights','other'
                  )),
  instructions    TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  media_images    TEXT NOT NULL DEFAULT '[]',
  media_video_url TEXT,
  is_user_created INTEGER NOT NULL DEFAULT 0,
  is_assisted     INTEGER NOT NULL DEFAULT 0,
  is_hidden       INTEGER NOT NULL DEFAULT 0,
  derived_from    TEXT,
  name_key        TEXT NOT NULL DEFAULT '',
  search_key      TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exercise_texts (
  exercise_id  TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  locale       TEXT NOT NULL,
  name         TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  notes        TEXT NOT NULL DEFAULT '',
  name_key     TEXT NOT NULL DEFAULT '',
  search_key   TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (exercise_id, locale)
);

CREATE TABLE IF NOT EXISTS exercise_muscles (
  exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  muscle_id       TEXT NOT NULL REFERENCES muscles(id),
  activation_type TEXT NOT NULL CHECK (activation_type IN ('primary', 'secondary')),
  PRIMARY KEY (exercise_id, muscle_id)
);

CREATE TABLE IF NOT EXISTS exercise_similars (
  exercise_id         TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  similar_exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  method              TEXT NOT NULL DEFAULT 'embedding'
                        CHECK (method IN ('embedding', 'muscle_activation')),
  similarity          REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (exercise_id, similar_exercise_id, method)
);

CREATE TABLE IF NOT EXISTS exercise_embeddings (
  exercise_id TEXT PRIMARY KEY REFERENCES exercises(id) ON DELETE CASCADE,
  model       TEXT NOT NULL,
  dim         INTEGER NOT NULL,
  vector      BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS workouts (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  created_from TEXT,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  status       TEXT NOT NULL DEFAULT 'in_progress'
                 CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  notes        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS templates (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  description        TEXT NOT NULL DEFAULT '',
  tags               TEXT NOT NULL DEFAULT '[]',
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  source_type        TEXT NOT NULL DEFAULT 'user'
                       CHECK (source_type IN ('user', 'imported')),
  source_author      TEXT,
  source_original_id TEXT,
  source_imported_at TEXT
);

CREATE TABLE IF NOT EXISTS exercise_groups (
  id          TEXT PRIMARY KEY,
  workout_id  TEXT REFERENCES workouts(id) ON DELETE CASCADE,
  template_id TEXT REFERENCES templates(id) ON DELETE CASCADE,
  group_type  TEXT NOT NULL DEFAULT 'standard'
                CHECK (group_type IN (
                  'standard','superset','circuit','complex',
                  'emom','tabata','amrap'
                )),
  order_index INTEGER NOT NULL,
  config      TEXT NOT NULL DEFAULT '{}',
  CHECK (
    (workout_id IS NOT NULL AND template_id IS NULL) OR
    (workout_id IS NULL AND template_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS exercise_entries (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES exercise_groups(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises(id),
  order_index INTEGER NOT NULL,
  notes       TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sets (
  id               TEXT PRIMARY KEY,
  entry_id         TEXT NOT NULL REFERENCES exercise_entries(id) ON DELETE CASCADE,
  order_index      INTEGER NOT NULL,
  set_type         TEXT NOT NULL DEFAULT 'working'
                     CHECK (set_type IN ('warmup','working','drop','failure','backoff')),
  weight           REAL NOT NULL DEFAULT 0,
  weight_unit      TEXT NOT NULL DEFAULT 'kg' CHECK (weight_unit IN ('kg', 'lb')),
  load_modifier    TEXT NOT NULL DEFAULT 'total'
                     CHECK (load_modifier IN ('total','added','assisted','bodyweight')),
  reps             INTEGER,
  duration_seconds INTEGER,
  target_reps      INTEGER,
  rpe              REAL,
  rir              INTEGER,
  rest_seconds     INTEGER NOT NULL DEFAULT 60,
  completed        INTEGER NOT NULL DEFAULT 0,
  completed_at     TEXT
);

CREATE TABLE IF NOT EXISTS set_defaults (
  entry_id     TEXT PRIMARY KEY REFERENCES exercise_entries(id) ON DELETE CASCADE,
  warmup_sets  INTEGER NOT NULL DEFAULT 0,
  working_sets INTEGER NOT NULL DEFAULT 3,
  target_reps  INTEGER NOT NULL DEFAULT 10,
  rest_seconds INTEGER NOT NULL DEFAULT 90,
  weight_unit  TEXT NOT NULL DEFAULT 'kg' CHECK (weight_unit IN ('kg', 'lb'))
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

`;

export const CREATE_INDEXES = `

CREATE INDEX IF NOT EXISTS idx_exercises_name ON exercises(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_exercises_name_key ON exercises(name_key);
CREATE INDEX IF NOT EXISTS idx_exercise_texts_locale ON exercise_texts(locale, exercise_id);
CREATE INDEX IF NOT EXISTS idx_exercise_texts_name_key ON exercise_texts(name_key);
CREATE INDEX IF NOT EXISTS idx_exercises_type ON exercises(type);
CREATE INDEX IF NOT EXISTS idx_exercises_equipment ON exercises(equipment);
CREATE INDEX IF NOT EXISTS idx_exercise_muscles_muscle
  ON exercise_muscles(muscle_id, activation_type);
CREATE INDEX IF NOT EXISTS idx_exercise_muscles_exercise
  ON exercise_muscles(exercise_id, activation_type);
CREATE INDEX IF NOT EXISTS idx_exercise_similars_lookup
  ON exercise_similars(exercise_id, method, similarity DESC);
CREATE INDEX IF NOT EXISTS idx_workouts_started_at ON workouts(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workouts_status ON workouts(status);
CREATE INDEX IF NOT EXISTS idx_exercise_groups_workout
  ON exercise_groups(workout_id) WHERE workout_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exercise_groups_template
  ON exercise_groups(template_id) WHERE template_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exercise_entries_group
  ON exercise_entries(group_id, order_index);
CREATE INDEX IF NOT EXISTS idx_sets_entry
  ON sets(entry_id, order_index);

`;

// -- Taxonomy seed (generated from domain/taxonomy.ts — do not hand-edit) ------

function sqlEscape(s: string): string {
  return s.replace(/'/g, "''");
}

export const SEED_MUSCLES =
  `INSERT OR IGNORE INTO muscle_groups (id, name, region) VALUES\n` +
  MUSCLE_GROUPS.map(g => `  ('${g.id}', '${sqlEscape(g.name)}', '${g.region}')`).join(",\n") +
  ";\n\n" +
  `INSERT OR IGNORE INTO muscles (id, name, muscle_group_id) VALUES\n` +
  MUSCLES.map(m => `  ('${m.id}', '${sqlEscape(m.name)}', '${m.muscleGroupId}')`).join(",\n") +
  ";\n";

export const SEED_SETTINGS = `

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('user', '{"name":"","gender":"unspecified","bodyweightKg":70,"preferredUnit":"kg"}'),
  ('restTimer', '{"defaultWarmupSeconds":60,"defaultWorkingSeconds":120,"defaultDropSeconds":30,"vibration":true,"sound":true}'),
  ('display', '{"carouselItems":10,"heatmapDefaultDays":30}');

`;

// -- Initialization & migrations -----------------------------------------------

async function createAll(db: DatabaseAdapter): Promise<void> {
  await db.execAsync(CREATE_TABLES);
  await db.execAsync(CREATE_INDEXES);
  await db.execAsync(SEED_MUSCLES);
  await db.execAsync(SEED_SETTINGS);
}

export async function initializeDatabase(db: DatabaseAdapter): Promise<void> {
  await db.execAsync("PRAGMA journal_mode = WAL;");
  await db.execAsync("PRAGMA foreign_keys = ON;");
  await db.execAsync(
    "CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);"
  );

  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM schema_meta WHERE key = 'schema_version'"
  );
  const currentVersion = row ? parseInt(row.value, 10) : 0;

  if (currentVersion === 0) {
    // Fresh install — create everything at the current version.
    await createAll(db);
  } else if (currentVersion < SCHEMA_VERSION) {
    for (let v = currentVersion + 1; v <= SCHEMA_VERSION; v++) {
      const migrate = migrations[v];
      if (migrate) await migrate(db);
    }
  }

  await db.runAsync(
    `INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [String(SCHEMA_VERSION)]
  );
}

type MigrationFn = (db: DatabaseAdapter) => Promise<void>;

/**
 * Destructive rebuild (pre-release, no data preserved).
 * Drops every table and recreates the current schema. The exercise catalog
 * is reseeded by SeedService on next launch; workouts, templates, settings
 * and user-created exercises are lost.
 */
async function rebuildAll(db: DatabaseAdapter): Promise<void> {
  // Forget the catalog version too, so SeedService reseeds after the rebuild.
  await db.execAsync("DELETE FROM schema_meta WHERE key = 'catalog_version';");
  const tables = [
    "sets", "set_defaults", "exercise_entries", "exercise_groups",
    "workouts", "templates",
    "exercise_similar", "exercise_similars", "exercise_embeddings", "exercise_texts",
    "exercise_muscles", "exercises", "muscles", "muscle_groups",
    "settings",
  ];
  await db.execAsync("PRAGMA foreign_keys = OFF;");
  for (const t of tables) {
    await db.execAsync(`DROP TABLE IF EXISTS ${t};`);
  }
  await db.execAsync("PRAGMA foreign_keys = ON;");
  await createAll(db);
}

const migrations: Record<number, MigrationFn> = {
  /** v1 → v2: destructive rebuild. */
  2: rebuildAll,
  /**
   * v2 → v3: exercises.is_assisted flag — destructive rebuild, same policy.
   * The flag reaches devices through the regenerated seed asset (which bakes
   * in the domain/assisted.ts heuristic), not through a data backfill.
   */
  3: rebuildAll,
  /**
   * v3 → v4: adds exercises.derived_from (provenance link for "my version"
   * copies of catalog exercises). Non-destructive.
   */
  4: async (db) => {
    const cols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info(exercises)"
    );
    if (!cols.some(c => c.name === "derived_from")) {
      await db.execAsync("ALTER TABLE exercises ADD COLUMN derived_from TEXT;");
    }
  },
  /**
   * v4 → v5: multi-language catalog (exercise_texts, name/search keys,
   * is_hidden). Destructive rebuild (pre-release): the catalog is
   * reseeded on next launch; workouts, templates, settings and user
   * exercises are lost.
   */
  5: rebuildAll,
};
