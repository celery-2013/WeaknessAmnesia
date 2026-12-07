// ============================================================================
// Localized display names for the fixed taxonomy (muscles, muscle groups,
// exercise types, equipment). IDs never change; only labels are translated.
// Also: muscle-name matching for search (query text → muscle ids).
// ============================================================================

import {
  MUSCLES, MUSCLE_GROUPS, MUSCLE_NAME, MUSCLE_GROUP_NAME, EXERCISE_TYPE_NAME, EQUIPMENT_NAME,
} from "../domain/taxonomy";
import { translateDynamic } from "./translate";
import { normalizeText } from "./normalize";
import type { Locale } from "./locales";

export const muscleName = (id: string, locale: Locale) =>
  translateDynamic(locale, `muscle.${id}`, MUSCLE_NAME[id] ?? id);
export const muscleGroupName = (id: string, locale: Locale) =>
  translateDynamic(locale, `group.${id}`, MUSCLE_GROUP_NAME[id] ?? id);
export const exerciseTypeName = (id: string, locale: Locale) =>
  translateDynamic(locale, `type.${id}`, EXERCISE_TYPE_NAME[id] ?? id);
export const equipmentName = (id: string, locale: Locale) =>
  translateDynamic(locale, `equipment.${id}`, EQUIPMENT_NAME[id] ?? id);

/**
 * Muscle ids whose name — or whose group's name — contains the (normalized)
 * token, in the current language or English. Used by exercise search: the
 * text is matched here in memory, and only the ids go to SQL.
 *   "espalda" → group "back" → [lats, trapezius, lower-back]
 */
export function matchMuscleIds(normalizedToken: string, locale: Locale): string[] {
  if (!normalizedToken) return [];
  const locales: Locale[] = locale === "en" ? ["en"] : [locale, "en"];
  const hit = (s: string) => normalizeText(s).includes(normalizedToken);
  const ids = new Set<string>();
  for (const g of MUSCLE_GROUPS) {
    if (locales.some(l => hit(muscleGroupName(g.id, l)))) {
      for (const m of MUSCLES) if (m.muscleGroupId === g.id) ids.add(m.id);
    }
  }
  for (const m of MUSCLES) {
    if (locales.some(l => hit(muscleName(m.id, l)))) ids.add(m.id);
  }
  return [...ids];
}
