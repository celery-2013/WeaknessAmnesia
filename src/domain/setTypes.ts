// ============================================================================
// Set-type definitions — emoji, colour, and (translated) labels describing how
// each type affects statistics.
// Single source for the active-workout chips, the explainer modal, and any
// future legend. Stats treatment text is kept consistent with domain/stats.ts.
// ============================================================================

import type { SetType } from "../types";
import type { TFunction } from "../i18n/translate";

export interface SetTypeDef {
  id: SetType;
  emoji: string;
  color: string;      // chip accent
}

/** Language-independent parts. Text lives in i18n/strings (setType.<id>.*). */
export const SET_TYPE_DEFS: Record<SetType, SetTypeDef> = {
  working: { id: "working", emoji: "🏋️", color: "#F2635F" },
  warmup:  { id: "warmup",  emoji: "🔥", color: "#FFA836" },
  drop:    { id: "drop",    emoji: "⬇️", color: "#8B7CF6" },
  failure: { id: "failure", emoji: "✖️", color: "#F25CA2" },
  backoff: { id: "backoff", emoji: "↩️", color: "#3DDC97" },
};

export interface SetTypeText {
  label: string;      // short chip label
  name: string;       // full name
  blurb: string;      // what it is
  statsNote: string;  // how it affects the summary/statistics
}

/** Translated text for a set type. Stats wording is kept consistent with domain/stats.ts. */
export function setTypeText(id: SetType, t: TFunction): SetTypeText {
  return {
    label: t(`setType.${id}.label`),
    name: t(`setType.${id}.name`),
    blurb: t(`setType.${id}.blurb`),
    statsNote: t(`setType.${id}.stats`),
  };
}

/** Order used when cycling set types by tapping the chip. */
export const SET_TYPE_CYCLE: SetType[] = ["working", "warmup", "drop", "failure", "backoff"];

export function nextSetType(current: SetType): SetType {
  const idx = SET_TYPE_CYCLE.indexOf(current);
  return SET_TYPE_CYCLE[(idx + 1) % SET_TYPE_CYCLE.length];
}
