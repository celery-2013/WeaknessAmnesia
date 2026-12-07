# SeedService

> Installs, and later upgrades, the 658-exercise catalog with its Spanish and Portuguese text, in one transaction, without touching user data.

`src/services/SeedService.ts`

---

## API

### `seedCatalogIfNeeded(seed, packs): Promise<CatalogSeedResult>`

The entry point used by `DataLayerProvider` (and `npm run seed`).

- `seed`: `assets/seed/exercises.seed.json` (catalog + English text + `catalogVersion`)
- `packs`: `assets/seed/exercises.text.<locale>.json` for every translated language

Compares `seed.catalogVersion` with `schema_meta.catalog_version`. Same → returns `{ seeded: false }`. Different or missing → `seedCatalog()`.

### `seedCatalog(seed, packs): Promise<CatalogSeedResult>`

One transaction:

1. Catalog rows (`is_user_created = 0`) no longer in the seed: **deleted**, or **hidden** (`is_hidden = 1`) if a workout/template entry references them.
2. **Upsert** every catalog exercise (batched `INSERT … ON CONFLICT(id) DO UPDATE … WHERE is_user_created = 0`), computing `name_key` / `search_key`. A user exercise that shares an id is never overwritten.
3. Replace their `exercise_muscles`, `exercise_similars` (method `embedding`) and `exercise_texts`.
4. Store `catalog_version`.

Rejects text packs whose `catalogVersion` differs from the base (half-rebuilt seed).

Returns `{ seeded, catalogVersion, exercises, muscleLinks, similarLinks, translations, removed, hidden }`.

### `isSeeded(seed?)` / `getCatalogVersion()`

`isSeeded(seed)` is true when the installed version equals the bundled one; `isSeeded()` just checks that some catalog is installed.

### `seedEmbeddings(seed): Promise<number>`

Inserts 384-dim vectors (base64 → BLOB) for exercises that exist. Not called at the moment: no embeddings are shipped (see [known issues](../known-issues.md)).

---

## Init flow in DataLayerProvider

```
1. Open DB + run migrations
2. createDataLayer(db)
3. Resolve language (settings.language + phone) → dl.setLocale()
4. await seedCatalogIfNeeded(base, [es-419 pack, pt-BR pack])   ← fast no-op when current
5. Show app UI
```

---

## Notes

- Updating the catalog (new text, translations, aliases, exercises) needs **no schema bump** — rebuild the seed and the new `catalogVersion` triggers an in-place upgrade on next launch.
- A destructive schema migration clears `catalog_version`, so the catalog is reseeded after it.
- See [Seed Data Pipeline](../seed-data.md) and [Languages (i18n)](../i18n.md).
