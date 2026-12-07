import type { Locale } from "./locales";

/**
 * The data layer's current content language, shared by every repository
 * that returns display text. Changed with DataLayer.setLocale().
 */
export class LocaleRef {
  current: Locale = "en";
}
