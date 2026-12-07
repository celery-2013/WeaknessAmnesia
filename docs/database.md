# Database Schema

SQLite via `expo-sqlite`. Current schema version: **v5**. Multi-language model: see [Languages (i18n)](i18n.md).

---

## Entity Relationship Diagram

```
muscle_groups (13)
    └── muscles (23)
            └── exercise_muscles ──────────── exercises (658 catalog + user)
                                                   ├── exercise_texts (es-419, pt-BR)
                                                   ├── exercise_similars (self-join)
                                                   └── exercise_embeddings (empty for now)

workouts
    └── exercise_groups
            └── exercise_entries ── exercises
                    └── sets

templates
    └── exercise_groups
            └── exercise_entries ── exercises
                    └── set_defaults

settings (key/value)
schema_meta (key/value)
```

---

## Tables

### `muscle_groups`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | e.g. `"shoulders"`, `"abs"` |
| `name` | TEXT | Display name |
| `region` | TEXT | `upper` \| `core` \| `lower` |

13 rows, seeded from `domain/taxonomy.ts`.

---

### `muscles`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | e.g. `"rear-deltoids"`, `"rotator-cuff"` |
| `name` | TEXT | Display name |
| `muscle_group_id` | TEXT FK → muscle_groups | |

23 rows, seeded from `domain/taxonomy.ts`.

---

### `exercises`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | Slug of the English name, e.g. `"bench-press"` — never changes with language |
| `name` | TEXT | **Canonical English** for catalog rows; the user's own text for user rows |
| `type` | TEXT | `strength` \| `cardio` \| `mobility` \| `other` |
| `equipment` | TEXT | `bodyweight` \| `barbells` \| `dumbbells` \| `kettlebells` \| `machines` \| `cables` \| `bands` \| `free-weights` \| `other` |
| `instructions` | TEXT | Step-by-step cues |
| `notes` | TEXT | Context / tips |
| `media_images` | TEXT | JSON array of image URLs |
| `media_video_url` | TEXT | Optional video URL |
| `is_user_created` | INTEGER | `0` = catalog, `1` = user-defined |
| `is_assisted` | INTEGER | `1` if exercise uses band/machine assistance |
| `is_hidden` | INTEGER | `1` = kept for import matching only, never in search (deprecated / removed-but-referenced) |
| `derived_from` | TEXT FK → exercises | Set when forking a catalog exercise |
| `name_key` | TEXT | `normalizeText(name)` — accent/case-folded, for exact name matching |
| `search_key` | TEXT | `\|name\|alias…\|` normalized — for search (English aliases on catalog rows) |
| `created_at` | TEXT | ISO 8601 timestamp |

Indexes: `name COLLATE NOCASE`, `name_key`, `type`, `equipment`.

---

### `exercise_texts`
Per-language catalog text (v5). Reads overlay it: `COALESCE(t.name, e.name)`.

| Column | Type | Notes |
|---|---|---|
| `exercise_id` | TEXT FK → exercises | `ON DELETE CASCADE` |
| `locale` | TEXT | `es-419` \| `pt-BR` (English lives in `exercises`) |
| `name` / `instructions` / `notes` | TEXT | Translated text |
| `name_key` / `search_key` | TEXT | Normalized, as in `exercises` (search_key includes that language's aliases) |

PK `(exercise_id, locale)`. Indexes: `(locale, exercise_id)`, `name_key`.

---

### `exercise_muscles`
| Column | Type | Notes |
|---|---|---|
| `exercise_id` | TEXT FK → exercises | |
| `muscle_id` | TEXT FK → muscles | |
| `activation_type` | TEXT | `primary` \| `secondary` |

PK: `(exercise_id, muscle_id)` — one row per muscle per exercise; activation type encoded in the row.

Indexes: `(muscle_id, activation_type)`, `(exercise_id, activation_type)`.

---

### `exercise_similars`
| Column | Type | Notes |
|---|---|---|
| `exercise_id` | TEXT FK → exercises | |
| `similar_exercise_id` | TEXT FK → exercises | |
| `method` | TEXT | `embedding` \| `muscle_activation` |
| `similarity` | REAL | Cosine similarity 0–1 |

PK: `(exercise_id, similar_exercise_id, method)` — allows two methods to coexist.

Index: `(exercise_id, method, similarity DESC)` for efficient top-N queries.

---

### `exercise_embeddings`
| Column | Type | Notes |
|---|---|---|
| `exercise_id` | TEXT PK FK → exercises | |
| `model` | TEXT | e.g. `"dataset-v1-384"` |
| `dim` | INTEGER | Vector dimension (384) |
| `vector` | BLOB | Little-endian Float32 array |

Loaded lazily in the background after the UI is interactive.

---

### `workouts`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `name` | TEXT | e.g. `"Push Day"` |
| `created_from` | TEXT | Template ID if started from a template |
| `started_at` | TEXT | ISO 8601 |
| `finished_at` | TEXT | Null while in progress |
| `status` | TEXT | `in_progress` \| `completed` \| `cancelled` |
| `notes` | TEXT | |

Indexes: `started_at DESC`, `status`.

---

### `templates`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `name` | TEXT | |
| `description` | TEXT | |
| `tags` | TEXT | JSON array of strings |
| `created_at` | TEXT | ISO 8601 |
| `updated_at` | TEXT | ISO 8601 |
| `source_type` | TEXT | `user` \| `imported` |
| `source_author` | TEXT | Null for user-created |
| `source_original_id` | TEXT | Original template ID from exporter |
| `source_imported_at` | TEXT | ISO 8601, null for user-created |

---

### `exercise_groups`
Shared by workouts **and** templates — exactly one of `workout_id` / `template_id` is non-null.

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `workout_id` | TEXT FK → workouts | Null for template groups |
| `template_id` | TEXT FK → templates | Null for workout groups |
| `group_type` | TEXT | `standard` \| `superset` \| `circuit` \| `complex` \| `emom` \| `tabata` \| `amrap` |
| `order_index` | INTEGER | 1-based, determines display order |
| `config` | TEXT | JSON — group-type-specific config (rounds, interval, etc.) |

CHECK constraint ensures exactly one of `workout_id` / `template_id` is set.

---

### `exercise_entries`
One row per exercise appearing in a group (a group can have multiple entries for supersets).

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `group_id` | TEXT FK → exercise_groups | |
| `exercise_id` | TEXT FK → exercises | |
| `order_index` | INTEGER | |
| `notes` | TEXT | Per-entry coaching note |

Index: `(group_id, order_index)`.

---

### `sets`
One row per set in a workout entry.

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `entry_id` | TEXT FK → exercise_entries | |
| `order_index` | INTEGER | Within entry; maintained contiguously |
| `set_type` | TEXT | `warmup` \| `working` \| `drop` \| `failure` \| `backoff` |
| `weight` | REAL | Always stored positive (assisted sign handled in display layer) |
| `weight_unit` | TEXT | `kg` \| `lb` |
| `load_modifier` | TEXT | `total` \| `added` \| `assisted` \| `bodyweight` |
| `reps` | INTEGER | Null = not recorded |
| `duration_seconds` | INTEGER | Null = not a timed set |
| `target_reps` | INTEGER | Prescribed target |
| `rpe` | REAL | Rate of perceived exertion (0–10) |
| `rir` | INTEGER | Reps in reserve |
| `rest_seconds` | INTEGER | Intended rest after this set |
| `completed` | INTEGER | `0` = planned, `1` = done |
| `completed_at` | TEXT | ISO 8601 timestamp, null until completed |

Index: `(entry_id, order_index)`.

---

### `set_defaults`
Template-only. Prescribes how many sets to generate when starting from a template.

| Column | Type | Notes |
|---|---|---|
| `entry_id` | TEXT PK FK → exercise_entries | |
| `warmup_sets` | INTEGER | |
| `working_sets` | INTEGER | |
| `target_reps` | INTEGER | |
| `rest_seconds` | INTEGER | |
| `weight_unit` | TEXT | `kg` \| `lb` |

---

### `settings`
| Column | Type | Notes |
|---|---|---|
| `key` | TEXT PK | `user` \| `restTimer` \| `display` \| `stats` \| `workoutPrefs` |
| `value` | TEXT | JSON-encoded settings object |

See [Settings Reference](settings.md) for all keys and their fields.

---

### `schema_meta`
| Column | Type | Notes |
|---|---|---|
| `key` | TEXT PK | `"schema_version"` or `"catalog_version"` |
| `value` | TEXT | Schema version as string (currently `"5"`); catalog version = content hash of the bundled seed (see [i18n §4](i18n.md#4-seed-assets-and-catalog-upgrades)) |

---

## Migrations

| Version | Type | Changes |
|---|---|---|
| v1 → v2 | **Destructive rebuild** | Exercise type/equipment schema redesign |
| v2 → v3 | **Destructive rebuild** | Added `is_assisted` flag to exercises |
| v3 → v4 | Non-destructive `ALTER TABLE` | Added `exercises.derived_from` for exercise forking |
| v4 → v5 | **Destructive rebuild** | Multi-language catalog: `exercise_texts`, `name_key`/`search_key`, `is_hidden`; content-versioned catalog |

> **Catalog content is not a schema change.** Updating exercises or translations only changes the seed's `catalogVersion`; `SeedService.seedCatalogIfNeeded()` upgrades the catalog in place without touching user data.

> **Note on destructive migrations**: v2, v3 and v5 drop all user data. This was accepted during pre-release development. Any future migration that ships to users with real workout history must be non-destructive — add columns with defaults, create new tables, migrate data explicitly.

---

## Conventions

- **IDs**: nanoid-style random strings (generated by `src/utils/id.ts`)
- **Timestamps**: ISO 8601 strings (`new Date().toISOString()`)
- **Booleans**: stored as `0` / `1` integers (SQLite has no boolean type)
- **JSON columns**: `media_images`, `tags`, `config`, `settings.value` — always parse before use
- **Foreign keys**: `PRAGMA foreign_keys = ON` is set at connection time; cascaded deletes are used for all child tables
- **WAL mode**: `PRAGMA journal_mode = WAL` for better concurrent read performance
- **Order indexes**: 1-based integers, maintained contiguously by the repository (see `reorderSets`, `removeSet`)
