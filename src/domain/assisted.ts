// ============================================================================
// Assisted-exercise heuristic — default value for Exercise.isAssisted.
//
// Applied in two places that MUST stay consistent:
//   - scripts/build-seed.ts (bakes the flag into the seed asset)
//   - db/schema.ts migration v3 (backfills existing databases via SQL:
//     LOWER(name) LIKE '%assist%' OR LOWER(name) IN ('banded muscle-up'))
//
// "Banded" alone is NOT a valid signal (Banded Face Pull, Bench Press
// Against Band use the band as ADDED resistance), so the allowlist is
// explicit and slug-based.
// ============================================================================

import { slugify } from "./taxonomy";

export const ASSISTED_NAME_PATTERN = /assist/i;

/** Slugs of assisted exercises the name pattern alone would miss. */
export const ASSISTED_ALLOWLIST: ReadonlySet<string> = new Set([
  "banded-muscle-up",
]);

export function isAssistedExerciseName(name: string): boolean {
  return ASSISTED_NAME_PATTERN.test(name) || ASSISTED_ALLOWLIST.has(slugify(name));
}
