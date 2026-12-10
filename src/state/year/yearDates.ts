/*
 * The date wording the year page uses, in the app locale and the PC's local time. English reads
 * day-first ("4 January") to sit beside the French "4 janvier".
 */

// -- Type Imports --
import type { Locale } from "../../i18n/types";
import type { LocalDay } from "../../types";

const DATE_TAGS: Record<Locale, string> = { en: "en-GB", fr: "fr-FR" };

function format(date: Date, locale: Locale, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(DATE_TAGS[locale], options).format(date);
}

/** "4 January". */
export function dayMonth(secs: number, locale: Locale): string {
  return format(new Date(secs * 1000), locale, { day: "numeric", month: "long" });
}

/** "4 Jan". */
export function dayMonthShort(secs: number, locale: Locale): string {
  return format(new Date(secs * 1000), locale, { day: "numeric", month: "short" });
}

/** The evening a night starting at `secs` belongs to, as "Saturday 13 March": 01:00 is the evening before. */
export function nightEvening(secs: number, locale: Locale): string {
  return format(new Date((secs - 6 * 3600) * 1000), locale, { weekday: "long", day: "numeric", month: "long" });
}

/** A local calendar day as "3 April". */
export function localDayLabel(day: LocalDay, locale: Locale): string {
  return format(new Date(day.year, day.month - 1, day.day), locale, { day: "numeric", month: "long" });
}
