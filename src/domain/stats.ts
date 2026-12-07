// ============================================================================
// Stats policy — single source of truth for how sets count toward statistics.
//
// The same semantics are needed in TypeScript (live workout summary) and in
// SQL (history carousel, heatmap, volume-over-time). This module provides
// both: setCounts/effectiveWeight/setVolume for TS, and SQL fragment builders
// that inline the policy as numeric literals. The two sides are kept in
// lockstep by scripts/test-stats.ts — do not change one without the other.
//
// Volume per load modifier:
//   total      → w × reps
//   assisted   → max(bw − w, 0) × reps        (aid subtracts from body weight)
//   added      → (bw + w) × reps              (or w × reps when bw is off)
//   bodyweight → bw × reps                    (or 0 when bw is off)
// Warm-up sets are excluded entirely unless policy.countWarmupSets is true.
// ============================================================================

import type { StatsSettings, WorkoutSet } from "../types";

export interface StatsPolicy extends StatsSettings {
  bodyweightKg: number;
}

export const DEFAULT_STATS_POLICY: StatsPolicy = {
  countWarmupSets: false,
  countBodyweightVolume: true,
  bodyweightKg: 70,
};

/** True if the set participates in statistics under this policy. */
export function setCounts(
  set: Pick<WorkoutSet, "setType">,
  policy: StatsPolicy,
): boolean {
  return policy.countWarmupSets || set.setType !== "warmup";
}

/** Effective per-rep load of a set in kg (see header for the per-modifier rules). */
export function effectiveWeight(
  set: Pick<WorkoutSet, "loadModifier" | "weight">,
  policy: StatsPolicy,
): number {
  switch (set.loadModifier) {
    case "assisted":
      return Math.max(policy.bodyweightKg - set.weight, 0);
    case "added":
      return (policy.countBodyweightVolume ? policy.bodyweightKg : 0) + set.weight;
    case "bodyweight":
      return policy.countBodyweightVolume ? policy.bodyweightKg : 0;
    default: // "total"
      return set.weight;
  }
}

/** Volume of a set in kg: effectiveWeight × reps (null reps count as 1). */
export function setVolume(
  set: Pick<WorkoutSet, "loadModifier" | "weight" | "reps">,
  policy: StatsPolicy,
): number {
  return effectiveWeight(set, policy) * (set.reps ?? 1);
}

// -- SQL builders --------------------------------------------------------------

function num(n: number): string {
  return String(Number.isFinite(n) ? n : 0);
}

/** SQL CASE expression for a set's effective weight, policy inlined. */
export function effectiveWeightCaseSql(policy: StatsPolicy, alias = "s"): string {
  const bw = num(policy.bodyweightKg);
  const bwToggle = policy.countBodyweightVolume ? bw : "0";
  return `CASE ${alias}.load_modifier
    WHEN 'assisted' THEN MAX(${bw} - ${alias}.weight, 0)
    WHEN 'added' THEN ${bwToggle} + ${alias}.weight
    WHEN 'bodyweight' THEN ${bwToggle}
    ELSE ${alias}.weight END`;
}

/** SQL expression for a set's volume, policy inlined. */
export function volumeCaseSql(policy: StatsPolicy, alias = "s"): string {
  return `(${effectiveWeightCaseSql(policy, alias)}) * COALESCE(${alias}.reps, 1)`;
}

/** SQL fragment excluding warm-up sets when the policy says so ("" otherwise). */
export function warmupFilterSql(policy: StatsPolicy, alias = "s"): string {
  return policy.countWarmupSets ? "" : `AND ${alias}.set_type <> 'warmup'`;
}
