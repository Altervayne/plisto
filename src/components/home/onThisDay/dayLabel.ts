/*
 * The box's date wording, day first in both languages ("10 December 2026"), in the PC's local time.
 */

// -- Type Imports --
import type { Locale } from "../../../i18n/types";
import type { LocalDay } from "../../../types";

const TAGS: Record<Locale, string> = { en: "en-GB", fr: "fr-FR" };

/** A local day as "10 December 2026", or "10 December" without the year. */
export function dayLabel(day: LocalDay, locale: Locale, withYear: boolean): string {
  return new Intl.DateTimeFormat(TAGS[locale], {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(new Date(day.year, day.month - 1, day.day));
}
