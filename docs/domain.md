# Domain Logic

All domain logic lives in `src/domain/`. It is pure TypeScript — no database calls, no React. The domain is imported by both the UI layer (live stats) and the SQL builders (historical queries), ensuring the two never diverge.

---

## 1. Muscle Taxonomy (`taxonomy.ts`)

### Muscle Groups (13)

| ID | Name | Region |
|---|---|---|
| `abs` | Abs | core |
| `back` | Back | upper |
| `shoulders` | Shoulders | upper |
| `chest` | Chest | upper |
| `biceps` | Biceps | upper |
| `triceps` | Triceps | upper |
| `forearms` | Forearms | upper |
| `neck` | Neck | upper |
| `glutes` | Glutes | lower |
| `hip-flexor` | Hip flexor | lower |
| `posterior-thighs` | Posterior thighs | lower |
| `quads` | Quads | lower |
| `lower-legs` | Lower legs | lower |

### Canonical Muscles (23)

| ID | Name | Group |
|---|---|---|
| `abs` | Abs | abs |
| `obliques` | Obliques | abs |
| `lower-back` | Lower Back | back |
| `lats` | Lats | back |
| `trapezius` | Trapezius | back |
| `front-deltoids` | Front Deltoids | shoulders |
| `middle-deltoids` | Middle Deltoids | shoulders |
| `rear-deltoids` | Rear Deltoids | shoulders |
| `rotator-cuff` | Rotator Cuff | shoulders |
| `chest` | Chest | chest |
| `biceps` | Biceps | biceps |
| `triceps` | Triceps | triceps |
| `forearm-flexors` | Forearm Flexors | forearms |
| `forearm-extensors` | Forearm Extensors | forearms |
| `neck` | Neck | neck |
| `glutes` | Glutes | glutes |
| `abductors` | Abductors | glutes |
| `hip-flexor` | Hip Flexor | hip-flexor |
| `adductors` | Adductors | posterior-thighs |
| `hamstrings` | Hamstrings | posterior-thighs |
| `quads` | Quads | quads |
| `calves` | Calves | lower-legs |
| `tibialis-anterior` | Tibialis anterior | lower-legs |

These IDs are the **single source of truth** used in the exercise catalog (`exercise_muscles` table), the seed data, and the body map.

---

## 2. Body Map (`bodyMap.ts`)

`MUSCLE_TO_SLUG` translates canonical muscle IDs into slugs understood by the `react-native-body-highlighter` library. Slugs were **verified against the library's SVG bundle** (`bodyFront.js` / `bodyBack.js`). Several muscles share a region:

| Canonical Muscle ID | Body-Highlighter Slug |
|---|---|
| `abs` | `abs` |
| `obliques` | `obliques` |
| `lower-back` | `lower-back` |
| `lats` | `upper-back` |
| `trapezius` | `trapezius` |
| `front-deltoids` | `deltoids` |
| `middle-deltoids` | `deltoids` |
| `rear-deltoids` | `deltoids` |
| `rotator-cuff` | `deltoids` |
| `chest` | `chest` |
| `biceps` | `biceps` |
| `triceps` | `triceps` |
| `forearm-flexors` | `forearm` |
| `forearm-extensors` | `forearm` |
| `neck` | `neck` |
| `glutes` | `gluteal` |
| `hip-flexor` | `adductors` |
| `adductors` | `adductors` |
| `abductors` | *(omitted — no SVG region in library)* |
| `quads` | `quadriceps` |
| `hamstrings` | `hamstring` |
| `calves` | `calves` |
| `tibialis-anterior` | `tibialis` |

> **Critical**: If you add a new muscle, verify the slug exists in the library bundle before adding it here. Wrong slugs are truthy strings — they bypass the `if (!slug) continue` guard and silently render nothing.

### `musclesToBodyData(weights: Map<string, number>): BodyDatum[]`

Converts a `{muscleId → weight}` map into `{slug, intensity}` pairs:
1. Accumulate weights by slug (multiple muscles can share a slug)
2. Map accumulated weight to intensity 1–3:
   - `< 3` → **1 (Light)**
   - `≥ 3` → **2 (Moderate)**
   - `≥ 6` → **3 (Heavy)**

Used by `SummaryBody` (active workout) with primary = +3, secondary = +1 per exercise.

---

## 3. Color Coding

### Active Workout Body Map (`SummaryBody`)

Weight accumulates per exercise: primary muscle **+3**, secondary muscle **+1**.

| Threshold | Intensity | Color | Meaning |
|---|---|---|---|
| weight < 3 | Light | `#FFA836` orange | Secondary activations only |
| weight 3–5 | Moderate | `#F2635F` coral | Primary in 1 exercise |
| weight ≥ 6 | Heavy | `#ff6b6b` red | Primary in 2+ exercises |

### History Heatmap (`MuscleHeatmapView`)

Intensity is derived from raw **total set count** per muscle over the selected period.

| Threshold | Intensity | Color | Meaning |
|---|---|---|---|
| < 6 sets | Light | `#577BC1` blue | Low volume |
| 6–11 sets | Moderate | `#FCF259` yellow | Moderate volume |
| ≥ 12 sets | Heavy | `#ff6b6b` red | High volume |

> Note: The two views use different thresholds because the history heatmap aggregates many sessions (where hitting 12 sets is common), while the active workout map aggregates within a single session (where 6 sets per muscle is already high).

### Set Type Colors

| Type | Color | Hex |
|---|---|---|
| Working | Coral | `#F2635F` |
| Warmup | Orange | `#FFA836` |
| Drop | Purple | `#8B7CF6` |
| Failure | Pink | `#F25CA2` |
| Backoff | Green | `#3DDC97` |

---

## 4. Set Types (`setTypes.ts`)

Five set types cycle in order when the user taps the type chip:

```
working → warmup → drop → failure → backoff → working → ...
```

| Type | Emoji | Counts in stats? | Notes |
|---|---|---|---|
| `working` | 🏋️ | Always | Main effort set |
| `warmup` | 🔥 | Configurable (default: excluded) | Preparation; excluded from volume by default |
| `drop` | ⬇️ | Always | Immediate weight reduction from previous |
| `failure` | ✖️ | Always | Pushed to muscular failure |
| `backoff` | ↩️ | Always | Light recovery after a heavy set |

`nextSetType(current: SetType): SetType` — deterministic cycling, safe to call repeatedly.

---

## 5. Stats Policy (`stats.ts`)

The `StatsPolicy` object controls volume calculation app-wide:

```typescript
interface StatsPolicy {
  countWarmupSets: boolean;       // default false
  countBodyweightVolume: boolean; // default true
  bodyweightKg: number;           // from user profile, default 70
}
```

### Volume by Load Modifier

| Modifier | `countBodyweightVolume = true` | `countBodyweightVolume = false` |
|---|---|---|
| `total` | `weight × reps` | `weight × reps` |
| `added` | `(bw + weight) × reps` | `weight × reps` |
| `assisted` | `max(bw − weight, 0) × reps` | `max(bw − weight, 0) × reps` |
| `bodyweight` | `bw × reps` | `0` |

Where `bw = bodyweightKg`.

### Key Functions

```typescript
setCounts(set, policy): boolean
  // true if set participates in stats
  // false if warmup AND countWarmupSets is false

effectiveWeight(set, policy): number
  // per-rep load in kg, applying modifier + bw toggle

setVolume(set, policy): number
  // effectiveWeight × (reps ?? 1)

effectiveWeightCaseSql(policy): string
  // SQL CASE expression producing the same result as effectiveWeight()

volumeCaseSql(policy): string
  // SQL expression producing the same result as setVolume()

warmupFilterSql(policy): string
  // SQL WHERE clause: '' if counting warmups, "AND s.set_type != 'warmup'" otherwise
```

### TypeScript ↔ SQL Parity

`scripts/test-stats.ts` verifies that for every combination of load modifier and policy, the TypeScript helpers and the SQL builders produce identical results. If you change volume logic in one place, update the other and re-run `npm run test-stats`.

---

## 6. Assisted Exercise Detection (`assisted.ts`)

At seed time, each exercise is flagged `is_assisted` based on:

1. **Name pattern**: `/assist/i` — matches any name containing "assist"
2. **Allowlist**: A small set of exercises whose names don't match but that use assistance (e.g. `"banded-muscle-up"`)

The flag is baked into the seed asset at build time (`npm run build-seed`). At runtime, it's used by `WorkoutService.prefillSetsFor()` to auto-set `loadModifier = "assisted"` for new sets on these exercises.
