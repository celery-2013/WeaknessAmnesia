// ============================================================================
// Number and date formatting.
//
// Numbers use ONE convention in every language: period as the
// decimal separator and a narrow no-break space (U+202F) between thousands —
// "72.5 kg", "12 345 kg". Mixing a comma-decimal display with a
// period-decimal input would be ambiguous, so locale number formats are
// deliberately NOT used.
//
// Input: a comma typed on a phone keyboard is turned into a period as the
// user types (sanitizeDecimalInput), so the field always shows "72.5".
//
// Dates/weekdays DO follow the language ("sáb.", "ter.", "Oct 18").
// ============================================================================

import { INTL_TAG, type Locale } from "./locales";

export const THOUSANDS_SEPARATOR = " ";

/**
 * Format a number: period decimals, thin-space thousands.
 * maxDecimals defaults to 2 and trailing zeros are dropped (72.50 → "72.5").
 */
export function formatNumber(n: number, maxDecimals = 2): string {
  if (!Number.isFinite(n)) return "–";
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(n * factor) / factor;
  const negative = rounded < 0;
  const [intPart, fracPart] = Math.abs(rounded).toFixed(maxDecimals).split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEPARATOR);
  const frac = (fracPart ?? "").replace(/0+$/, "");
  return (negative ? "-" : "") + grouped + (frac ? "." + frac : "");
}

/** Whole numbers (volume totals, reps, set counts). */
export const formatInt = (n: number) => formatNumber(Math.round(n), 0);

/**
 * Normalize what the user is typing into a decimal field:
 * comma → period, drop anything that isn't a digit / period / leading minus,
 * keep only the first period. "72,5" → "72.5", "1.2.3" → "1.23".
 */
export function sanitizeDecimalInput(text: string, allowNegative = false): string {
  let s = text.replace(/,/g, ".");
  const negative = allowNegative && s.trimStart().startsWith("-");
  s = s.replace(/[^0-9.]/g, "");
  const firstDot = s.indexOf(".");
  if (firstDot >= 0) s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, "");
  return (negative ? "-" : "") + s;
}

/** Digits only (reps, seconds). */
export const sanitizeIntegerInput = (text: string) => text.replace(/[^0-9]/g, "");

/** Parse a decimal typed by the user; accepts "72,5" as well. NaN if invalid. */
export function parseDecimal(text: string): number {
  const s = sanitizeDecimalInput(text.trim(), true);
  if (s === "" || s === "-" || s === ".") return NaN;
  return Number(s);
}

// -- Dates -------------------------------------------------------------------------

export function formatDate(d: Date, locale: Locale, opts: Intl.DateTimeFormatOptions): string {
  try {
    return d.toLocaleDateString(INTL_TAG[locale], opts);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function formatDateTime(d: Date, locale: Locale, opts: Intl.DateTimeFormatOptions): string {
  try {
    return d.toLocaleString(INTL_TAG[locale], opts);
  } catch {
    return d.toISOString().replace("T", " ").slice(0, 16);
  }
}

/** "Sat", "sáb", "sáb." — engine-dependent punctuation is stripped for chips. */
export function weekdayShort(d: Date, locale: Locale): string {
  const s = formatDate(d, locale, { weekday: "short" }).replace(/\.$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
