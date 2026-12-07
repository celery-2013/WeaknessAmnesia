// ============================================================================
// Muscle → react-native-body-highlighter slug map.
// Single source shared by the home heatmap and the workout-summary body.
//
// Verified slugs come from bodyFront.js / bodyBack.js in the library bundle.
// Front slugs: abs, obliques, chest, biceps, triceps, forearm, neck,
//   trapezius, deltoids, quadriceps, adductors, calves, tibialis.
// Back slugs:  upper-back, lower-back, trapezius, deltoids, triceps,
//   forearm, neck, gluteal, hamstring, adductors, calves.
//
// Several canonical muscles collapse to one region, and some (abductors)
// have no corresponding region in the library SVG — they are omitted so
// the `if (!slug) continue` guard silently skips them rather than passing
// a wrong slug that renders nothing.
// ============================================================================

export const MUSCLE_TO_SLUG: Record<string, string> = {
  'abs': 'abs',
  'obliques': 'obliques',
  'lower-back': 'lower-back',
  'lats': 'upper-back',
  'trapezius': 'trapezius',
  'front-deltoids': 'deltoids',
  'middle-deltoids': 'deltoids',
  'rear-deltoids': 'deltoids',
  'rotator-cuff': 'deltoids',
  'chest': 'chest',
  'biceps': 'biceps',
  'triceps': 'triceps',
  'forearm-flexors': 'forearm',
  'forearm-extensors': 'forearm',
  'neck': 'neck',
  'glutes': 'gluteal',
  'hip-flexor': 'adductors',
  'adductors': 'adductors',
  // 'abductors' has no SVG region in react-native-body-highlighter — omitted.
  'quads': 'quadriceps',
  'hamstrings': 'hamstring',
  'calves': 'calves',
  'tibialis-anterior': 'tibialis',
};

export interface BodyDatum { slug: string; intensity: number }

/**
 * Aggregate {muscleId → weight} into body-highlighter data.
 * `intensity` 1..3 by relative weight; primary activations should be passed
 * with higher weight than secondary ones.
 */
export function musclesToBodyData(weights: Map<string, number>): BodyDatum[] {
  const bySlug = new Map<string, number>();
  for (const [muscleId, w] of weights) {
    if (w <= 0) continue;
    const slug = MUSCLE_TO_SLUG[muscleId];
    if (!slug) continue;
    bySlug.set(slug, (bySlug.get(slug) ?? 0) + w);
  }
  const out: BodyDatum[] = [];
  for (const [slug, w] of bySlug) {
    let intensity = 1;
    if (w >= 3) intensity = 2;
    if (w >= 6) intensity = 3;
    out.push({ slug, intensity });
  }
  return out;
}
