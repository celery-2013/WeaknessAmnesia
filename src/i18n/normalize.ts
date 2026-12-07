// ============================================================================
// Text normalization for search and name matching.
//
// SQLite's LIKE / COLLATE NOCASE only fold ASCII A–Z, so "cajon" would never
// match "cajón" and "ÉL" would not match "él". Instead we store a normalized
// copy of every searchable string (exercises.search_key, exercise_texts.
// search_key) and normalize the user's query the same way before the LIKE.
//
// Rules: lowercase · strip accents (NFD + remove combining marks) · every run
// of non-alphanumerics becomes one space · trimmed. So "Step-Up", "step up"
// and "STEP  UP" all normalize to "step up".
//
// Uses an explicit combining-marks range rather than \p{M} so it works on
// every JS engine the app targets (Hermes included).
// ============================================================================

const COMBINING_MARKS = /[̀-ͯ]/g;
const NON_ALNUM = /[^a-z0-9]+/g;

export function normalizeText(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(NON_ALNUM, " ")
    .trim();
}

/** Separator between entries inside a search_key (never produced by normalizeText). */
export const SEARCH_KEY_SEPARATOR = "|";

/** Build the stored search key: normalized name plus normalized aliases. */
export function buildSearchKey(name: string, aliases: readonly string[] = []): string {
  const parts = [name, ...aliases].map(normalizeText).filter(p => p.length > 0);
  return SEARCH_KEY_SEPARATOR + [...new Set(parts)].join(SEARCH_KEY_SEPARATOR) + SEARCH_KEY_SEPARATOR;
}

/** Escape LIKE wildcards; use together with `ESCAPE '\'` in the SQL. */
export function likeContains(normalizedQuery: string): string {
  return `%${normalizedQuery.replace(/[\\%_]/g, c => "\\" + c)}%`;
}

/**
 * Locale-aware comparison for alphabetical sorting (SQLite NOCASE sorts
 * "Él" after "Z"). Falls back to plain comparison if Intl.Collator is absent.
 */
export function makeNameComparator(intlTag: string): (a: string, b: string) => number {
  try {
    const collator = new Intl.Collator(intlTag, { sensitivity: "base", numeric: true });
    return (a, b) => collator.compare(a, b);
  } catch {
    return (a, b) => normalizeText(a).localeCompare(normalizeText(b));
  }
}
