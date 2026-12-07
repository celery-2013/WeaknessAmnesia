// ============================================================================
// Domain Taxonomy — single source of truth for muscles, muscle groups,
// exercise types, and equipment.
//
// Everything that needs to translate between English display names and
// canonical IDs must import from this module. Do NOT duplicate these maps
// elsewhere. (Translated labels live in src/i18n/strings.)
// ============================================================================

import type { BodyRegion, ExerciseType, Equipment, MuscleId } from "../types";

// --- Muscle groups (13) -----------------------------------------------------
// It drives search filters, volume-by-group charts, and region grouping.

export interface MuscleGroupDef {
  id: string;
  name: string;
  region: BodyRegion;
}

export const MUSCLE_GROUPS: MuscleGroupDef[] = [
  { id: "abs",              name: "Abs",              region: "core"  },
  { id: "back",             name: "Back",             region: "upper" },
  { id: "shoulders",        name: "Shoulders",        region: "upper" },
  { id: "chest",            name: "Chest",            region: "upper" },
  { id: "biceps",           name: "Biceps",           region: "upper" },
  { id: "triceps",          name: "Triceps",          region: "upper" },
  { id: "forearms",         name: "Forearms",         region: "upper" },
  { id: "neck",             name: "Neck",             region: "upper" },
  { id: "glutes",           name: "Glutes",           region: "lower" },
  { id: "hip-flexor",       name: "Hip flexor",       region: "lower" },
  { id: "posterior-thighs", name: "Posterior thighs", region: "lower" },
  { id: "quads",            name: "Quads",            region: "lower" },
  { id: "lower-legs",       name: "Lower legs",       region: "lower" },
];

// --- Muscles (23) -------------------------------------------------------------

export interface MuscleDef {
  id: MuscleId;
  name: string;
  muscleGroupId: string;
}

export const MUSCLES: MuscleDef[] = [
  { id: "abs",               name: "Abs",               muscleGroupId: "abs" },
  { id: "obliques",          name: "Obliques",          muscleGroupId: "abs" },
  { id: "lower-back",        name: "Lower Back",        muscleGroupId: "back" },
  { id: "lats",              name: "Lats",              muscleGroupId: "back" },
  { id: "trapezius",         name: "Trapezius",         muscleGroupId: "back" },
  { id: "front-deltoids",    name: "Front Deltoids",    muscleGroupId: "shoulders" },
  { id: "middle-deltoids",   name: "Middle Deltoids",   muscleGroupId: "shoulders" },
  { id: "rear-deltoids",     name: "Rear Deltoids",     muscleGroupId: "shoulders" },
  { id: "rotator-cuff",      name: "Rotator Cuff",      muscleGroupId: "shoulders" },
  { id: "chest",             name: "Chest",             muscleGroupId: "chest" },
  { id: "biceps",            name: "Biceps",            muscleGroupId: "biceps" },
  { id: "triceps",           name: "Triceps",           muscleGroupId: "triceps" },
  { id: "forearm-flexors",   name: "Forearm Flexors",   muscleGroupId: "forearms" },
  { id: "forearm-extensors", name: "Forearm Extensors", muscleGroupId: "forearms" },
  { id: "neck",              name: "Neck",              muscleGroupId: "neck" },
  { id: "glutes",            name: "Glutes",            muscleGroupId: "glutes" },
  { id: "abductors",         name: "Abductors",         muscleGroupId: "glutes" },
  { id: "hip-flexor",        name: "Hip Flexor",        muscleGroupId: "hip-flexor" },
  { id: "adductors",         name: "Adductors",         muscleGroupId: "posterior-thighs" },
  { id: "hamstrings",        name: "Hamstrings",        muscleGroupId: "posterior-thighs" },
  { id: "quads",             name: "Quads",             muscleGroupId: "quads" },
  { id: "calves",            name: "Calves",            muscleGroupId: "lower-legs" },
  { id: "tibialis-anterior", name: "Tibialis anterior", muscleGroupId: "lower-legs" },
];

// --- Lookup maps --------------------------------------------------------------

/** muscle id → group id (e.g. "hamstrings" → "posterior-thighs") */
export const MUSCLE_TO_GROUP: Record<string, string> = Object.fromEntries(
  MUSCLES.map(m => [m.id, m.muscleGroupId])
);

/** muscle id → display name */
export const MUSCLE_NAME: Record<string, string> = Object.fromEntries(
  MUSCLES.map(m => [m.id, m.name])
);

/** group id → display name */
export const MUSCLE_GROUP_NAME: Record<string, string> = Object.fromEntries(
  MUSCLE_GROUPS.map(g => [g.id, g.name])
);

/**
 * English display name → canonical muscle id (accepts a few legacy spellings).
 * Includes known casing variants and legacy typos.
 */
export const MUSCLE_NAME_TO_ID: Record<string, MuscleId> = {
  ...Object.fromEntries(MUSCLES.map(m => [m.name, m.id])) as Record<string, MuscleId>,
  "Hip flexor": "hip-flexor",
  "Rotato Cuff": "rotator-cuff", // legacy spelling
};

/** Derive the muscle-group ids activated by a set of (primary) muscle ids. */
export function deriveMuscleGroups(muscleIds: string[]): string[] {
  const groups = new Set<string>();
  for (const id of muscleIds) {
    const g = MUSCLE_TO_GROUP[id];
    if (g) groups.add(g);
  }
  return [...groups];
}

// --- Exercise types (4) ---------------------------------------------------------

export const EXERCISE_TYPES: { id: ExerciseType; name: string }[] = [
  { id: "strength", name: "Strength" },
  { id: "cardio",   name: "Cardio" },
  { id: "mobility", name: "Mobility" },
  { id: "other",    name: "Other" },
];

export const EXERCISE_TYPE_NAME_TO_ID: Record<string, ExerciseType> =
  Object.fromEntries(EXERCISE_TYPES.map(t => [t.name, t.id]));

export const EXERCISE_TYPE_NAME: Record<string, string> =
  Object.fromEntries(EXERCISE_TYPES.map(t => [t.id, t.name]));

// --- Equipment (9) ----------------------------------------------------------------

export const EQUIPMENT: { id: Equipment; name: string }[] = [
  { id: "bodyweight",   name: "Bodyweight" },
  { id: "barbells",     name: "Barbells" },
  { id: "dumbbells",    name: "Dumbbells" },
  { id: "kettlebells",  name: "Kettlebells" },
  { id: "machines",     name: "Machines" },
  { id: "cables",       name: "Cables" },
  { id: "bands",        name: "Bands" },
  { id: "free-weights", name: "Free Weights" },
  { id: "other",        name: "Other" },
];

export const EQUIPMENT_NAME_TO_ID: Record<string, Equipment> =
  Object.fromEntries(EQUIPMENT.map(e => [e.name, e.id]));

export const EQUIPMENT_NAME: Record<string, string> =
  Object.fromEntries(EQUIPMENT.map(e => [e.id, e.name]));

// --- Slugs -------------------------------------------------------------------------

/**
 * Convert an exercise name to its canonical URL-safe slug id.
 * Accents are folded first, so "Subida al cajón" → "subida-al-cajon"
 * (not "subida-al-caj-n").
 */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
