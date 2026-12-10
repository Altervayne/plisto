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

/** "Saturday 5 December". */
export function weekdayDayMonth(secs: number, locale: Locale): string {
  return format(new Date(secs * 1000), locale, { weekday: "long", day: "numeric", month: "long" });
}

/** "Sunday". */
export function weekdayName(secs: number, locale: Locale): string {
  return format(new Date(secs * 1000), locale, { weekday: "long" });
}

/** "Sun". */
export function weekdayShort(secs: number, locale: Locale): string {
  return format(new Date(secs * 1000), locale, { weekday: "short" });
}

/** Whether two instants fall on the same local calendar day. */
export function sameLocalDay(a: number, b: number): boolean {
  return new Date(a * 1000).toDateString() === new Date(b * 1000).toDateString();
}

/** A local calendar day as "3 April". */
export function localDayLabel(day: LocalDay, locale: Locale): string {
  return format(new Date(day.year, day.month - 1, day.day), locale, { day: "numeric", month: "long" });
}
