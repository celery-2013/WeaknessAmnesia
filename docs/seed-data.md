# Seed Data Pipeline

The exercise catalog has **658 exercises** in three languages (English source + es-419 + pt-BR) and ships bundled with the app. The sources under `data/` are validated and compiled into `assets/seed/` at build time. Translation workflow and srcHash: see [Languages (i18n)](i18n.md).

---

## Source

```
data/catalog/exercises.json   (~1.4 MB, not bundled)
```

One entry per exercise, sorted by id:

```json
{
  "id": "lat-pulldown",
  "name": "Lat Pulldown",
  "type": "strength",
  "equipment": "cables",
  "primaryMuscles": ["lats"],
  "secondaryMuscles": ["biceps", "rear-deltoids"],
  "instructions": "Sit at the machine…\nPull the bar…",
  "notes": "The lat pulldown…",
  "similar": [["neutral-close-grip-lat-pulldown", 0.9621]]
}
```

- `id` is permanent: renaming an exercise keeps its id (the build warns but accepts it).
- `type`, `equipment` and muscles use the canonical ids from `src/domain/taxonomy.ts`.
- `instructions`: one step per line. Translations must keep the same number of lines.
- `similar`: precomputed `[id, similarity]` pairs shown on the exercise page.

---

## Translations & aliases

```
data/i18n/exercises.es-419.json   translations + per-field srcHash
data/i18n/exercises.pt-BR.json
data/i18n/aliases.<locale>.json   search aliases (bundled only when "reviewed": true)
```

---

## Build Step

```bash
npm run build-seed
# → scripts/build-seed.ts
```

1. Reads `data/catalog/exercises.json`, `data/i18n/exercises.*.json` and `data/i18n/aliases.*.json`
2. Checks taxonomy ids, applies `isAssistedExerciseName()` and `isHiddenExerciseName()`
3. **Validates** — missing translations, empty text, instruction step-count mismatches, duplicate names per language, alias collisions and leaked translator notes are errors; stale srcHash and paragraph mismatches are warnings ([full table](i18n.md#34-build-checks-npm-run-build-seed)); `--strict` fails on warnings
4. Writes to `assets/seed/`:

### `exercises.seed.json`

```json
{
  "version": 2,
  "catalogVersion": "c4c79ff693fcae0e",
  "generatedAt": "2026-10-18T21:00:00.000Z",
  "count": 658,
  "exercises": [
    {
      "id": "lat-pulldown",
      "name": "Lat Pulldown",
      "type": "strength",
      "equipment": "cables",
      "instructions": "Sit at the machine…",
      "notes": "The lat pulldown…",
      "primaryMuscles": ["lats"],
      "secondaryMuscles": ["biceps", "rear-deltoids"],
      "isAssisted": false,
      "aliases": ["lat pull down"],
      "similar": [["neutral-close-grip-lat-pulldown", 0.9621]]
    }
  ]
}
```

- **`id`** — slug of the English name; the SQLite primary key in every language
- **`catalogVersion`** — content hash of the catalog + text packs; changes exactly when content changes
- **`isHidden`** (optional) — deprecated entries kept for import matching
- **`aliases`** (optional) — English search aliases

### `exercises.text.<locale>.json`

```json
{
  "version": 2, "locale": "es-419", "catalogVersion": "c4c79ff693fcae0e",
  "texts": { "lat-pulldown": { "name": "Jalón al pecho", "instructions": "…", "notes": "…", "aliases": ["polea al pecho"] } }
}
```

### Embeddings

Not shipped at the moment. The `exercise_embeddings` table and `SeedService.seedEmbeddings()` stay in place for when vectors are recomputed from the current text.

---

## Load Step (launch)

```
DataLayerProvider.init()
  └── SeedService.seedCatalogIfNeeded(base, packs)   ← no-op unless catalogVersion changed
```

See [SeedService documentation](services/SeedService.md).

---

## Developer Workflow

| Task | Command |
|---|---|
| Edit English text | `data/catalog/exercises.json` |
| Which translations are stale / missing | `npm run i18n-status` |
| Mark reviewed translations current | `npm run i18n-stamp -- <locale> <id…>` |
| Regenerate seed assets | `npm run build-seed` |
| Populate a local laptop database (Node, not device) | `npm run seed` |
| Ship catalog changes to devices | just rebuild — the new `catalogVersion` upgrades in place |

---

## Muscle ID Conventions

All muscle references in the seed data use the canonical IDs defined in `domain/taxonomy.ts`. Never use display names or abbreviations. If the source dataset uses a display name (e.g. `"Rotator Cuff"`), it must be translated through `MUSCLE_NAME_TO_ID` before insertion.

Known dataset quirk handled in taxonomy: `"Rotato Cuff"` (legacy typo in some source rows) maps to `"rotator-cuff"`.
