# VisualizationService

> **What it does in one sentence**: Runs the SQL queries that power the body heatmap and the volume-over-time charts, respecting the user's stats policy at query time.

`src/services/VisualizationService.ts`

---

## Why a dedicated service?

The heatmap and charts need to aggregate across the entire workout history — potentially thousands of sets. Loading all workouts through the `WorkoutRepository` hydration chain would be extremely expensive. `VisualizationService` queries the database directly, skipping the ORM-style hydration layer entirely.

---

## API

### `getHeatmapData(range: DateRange, policy?: StatsPolicy): Promise<HeatmapData>`

Returns a `MuscleIntensity[]` array — one entry per trained muscle in the date range.

```typescript
interface MuscleIntensity {
  muscleId: string;
  muscleName: string;
  muscleGroupId: string;
  primarySets: number;
  secondarySets: number;
  totalSets: number;
  primaryVolumeKg: number;
  secondaryVolumeKg: number;
  totalVolumeKg: number;
  primaryTimeSeconds: number;
  secondaryTimeSeconds: number;
  totalTimeSeconds: number;
}
```

**How it works:**

Two SQL queries run in sequence:

**Query 1 — Sets & Volume per muscle:**
```sql
SELECT m.id, m.name, m.muscle_group_id, em.activation_type,
       COUNT(s.id) as set_count,
       SUM(<volumeCaseSql>) as total_volume
FROM sets s
JOIN exercise_entries ee ON ee.id = s.entry_id
JOIN exercise_groups eg ON eg.id = ee.group_id
JOIN workouts w ON w.id = eg.workout_id
JOIN exercise_muscles em ON em.exercise_id = ee.exercise_id
JOIN muscles m ON m.id = em.muscle_id
WHERE w.status = 'completed'
  AND w.started_at BETWEEN ? AND ?
  AND s.completed = 1
  <warmupFilterSql>
GROUP BY m.id, em.activation_type
```

**Query 2 — Time per muscle:**
Estimates exercise duration per entry as the span from first to last completed set, plus a 45-second buffer. If all sets were completed at the same timestamp, the estimate collapses to 45 seconds.

```sql
CASE WHEN MAX(s.completed_at) IS NOT NULL AND MIN(s.completed_at) IS NOT NULL
     THEN (julianday(MAX) - julianday(MIN)) * 86400 + 45
     ELSE COUNT(s.id) * 45
END as duration_sec
```

Results from both queries are merged into a `Map<muscleId, MuscleIntensity>`.

---

### `getGroupedIntensity(range: DateRange, policy?: StatsPolicy): Promise<MuscleGroupIntensity[]>`

Wraps `getHeatmapData()` and aggregates the result by muscle group. Used in the volume chart scope picker to group muscles into broader categories (Shoulders, Back, etc.).

---

### `getVolumeOverTime(range, grouping, muscleOrGroupId?, policy?): Promise<VolumeOverTime[]>`

Returns a daily time series for the volume chart.

```typescript
type grouping = "muscle" | "muscle_group" | "full_body"
```

The query groups completed sets by `DATE(w.started_at)` and aggregates:
- `set_count`, `volume`, `duration` (from workout start→finish), `total_reps`, `heaviest_weight`, `workout_count`

When `grouping = "muscle"` or `"muscle_group"`, the query joins `exercise_muscles` to filter by `em.muscle_id` or `m.muscle_group_id`.

Volume uses `volumeCaseSql(policy)` and heaviest weight uses `effectiveWeightCaseSql(policy)` — the same SQL builders used everywhere else, guaranteeing consistency with the live workout summary.

---

## Used by

- `HomeScreen` — loads `getHeatmapData` for the "Muscles Worked" section and `getVolumeOverTime` for the daily bar chart
- `HomeScreen.loadOverview()` — period + scope changes trigger a fresh `getVolumeOverTime` call

---

## Notes

- `DateRange` is `{ from: string; to: string }` (ISO 8601) — computed by `periodToRange(key)` in `theme.ts`
- The stats policy is resolved at call time so toggling a setting immediately affects all future chart loads (no stale cache)
- Time estimation per entry is approximate; see [Known Issues](../known-issues.md) for a more accurate approach
