# WorkoutService

> **What it does in one sentence**: Decides what sets to pre-fill when you add an exercise to a workout, and tells you whether a completed set broke your personal record.

`src/services/WorkoutService.ts`

---

## Responsibilities

1. **Set prefill** — When a user adds an exercise, `WorkoutService` looks up the last session for that exercise and returns a ready-to-use set list. If no history exists, it returns a single blank working set.
2. **PR detection** — After a set is marked complete, `WorkoutService` compares the effective weight against the best performance in the configured lookback window and returns `true` if it's a new record.

---

## API

### `prefillSetsFor(exerciseId: string): Promise<WorkoutSetInput[]>`

Returns the set list to use when adding `exerciseId` to the current workout.

**Logic:**
1. Read `workoutPrefs.prefillLastSession` from settings
2. If `false` → return a single blank working set
3. If `true` → call `WorkoutRepository.getLastEntrySets(exerciseId)` to fetch the most recent completed session's sets
4. Strip `id` and `completedAt` (the new session starts uncompleted)
5. If `exerciseId` is an assisted exercise → force `loadModifier = "assisted"` on every set
6. If no previous session → fall back to a single blank set

### `checkPersonalRecord(exerciseId, set, setId): Promise<boolean>`

Returns `true` if `set` has a higher effective weight than any set for `exerciseId` within the lookback window.

**Logic:**
1. Skip if `set.setType === "warmup"` (warmups never count as PRs)
2. Compute `effectiveWeight(set, policy)` — skip if ≤ 0
3. Read `prLookback` + `prSinceDate` from settings to build the time range
4. Call `WorkoutRepository.getMaxEffectiveWeight(exerciseId, policy, sinceIso, excludeSetId)` — the current set is excluded from the benchmark so it can't compare against itself
5. Return `effective > benchmark`

---

## Where it's used

- `ActiveWorkoutScreen.handleAddExercise()` — calls `prefillSetsFor` after creating the exercise group
- `ActiveWorkoutScreen.handleCompleteSet()` — calls `checkPersonalRecord`; if `true`, adds the set ID to `prSetIds` and shows the 🏆 badge

---

## Notes

- PR detection always uses the stats policy from settings (same policy that drives all volume charts), so if `countBodyweightVolume` is toggled, the PR benchmark adjusts too.
- The `excludeSetId` parameter prevents a set from detecting itself as a PR on re-completion.
- The `since` lookback uses `prSinceDate` from settings — useful for "show me my PRs since I started this training block".
