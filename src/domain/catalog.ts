// ============================================================================
// Catalog rules shared by the build script and the app.
// ============================================================================

/**
 * Catalog entries kept only so old StrengthLog exports still resolve
 * (e.g. "Running (Deprecated, not in use)"). They ship with is_hidden = 1:
 * never offered in search, but still found by id or exact name on import.
 */
export function isHiddenExerciseName(name: string): boolean {
  return /\(deprecated\b/i.test(name);
}
