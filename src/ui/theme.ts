// ============================================================================
// UI Theme — StrengthLog-inspired dark palette used across all screens.
// ============================================================================

export const T = {
  bg: "#0B0D17",          // near-black app background
  card: "#1B2337",        // card surface
  cardAlt: "#232C47",     // elevated surface / card headers
  border: "#2A3350",
  accent: "#F2635F",      // coral — primary actions, active tab
  accentBar: "#FFA836",   // orange — carousel card side bar
  green: "#3DDC97",       // confirm / done
  text: "#FFFFFF",
  textDim: "#98A2B8",
  textFaint: "#5D6780",
  // chart legend colors
  cWorkouts: "#3DDC97",
  cVolume: "#F25CA2",
  cReps: "#8B7CF6",
  cHeaviest: "#F2635F",
  cSets: "#FFA836",
  cTime: "#4CD964",
} as const;

export const PERIODS = [
  { key: "7d",   label: "The last 7 days" },
  { key: "14d",  label: "The last 14 days" },
  { key: "28d",  label: "The last 28 days" },
  { key: "90d",  label: "The last 90 days" },
  { key: "year", label: "This year" },
  { key: "12m",  label: "The last 12 months" },
  { key: "all",  label: "Since start" },
] as const;

export type PeriodKey = typeof PERIODS[number]["key"];

export function periodToRange(key: PeriodKey): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString();
  const days = (n: number) =>
    new Date(now.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
  switch (key) {
    case "7d":  return { from: days(7), to };
    case "14d": return { from: days(14), to };
    case "28d": return { from: days(28), to };
    case "90d": return { from: days(90), to };
    case "year": return { from: new Date(now.getFullYear(), 0, 1).toISOString(), to };
    case "12m": return { from: days(365), to };
    case "all": return { from: new Date(2000, 0, 1).toISOString(), to };
  }
}

/** English fallback; screens use t(`period.${key}`) (see PeriodSelector). */
export function periodLabel(key: PeriodKey): string {
  return PERIODS.find(p => p.key === key)?.label ?? key;
}
