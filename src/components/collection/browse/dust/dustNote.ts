// -- Type Imports --
import type { Translate } from "../../../../i18n";
import type { Locale } from "../../../../i18n/types";

const DATE_TAGS: Record<Locale, string> = { en: "en-GB", fr: "fr-FR" };

/**
 * The quiet line under a dusty record: "Not played since July", with the year once it is not this
 * year's. Months and years in the PC's local time.
 */
export function dustNote(since: number, now: number, locale: Locale, t: Translate): string {
  const then = new Date(since * 1000);
  const sameYear = then.getFullYear() === new Date(now * 1000).getFullYear();
  const options: Intl.DateTimeFormatOptions = sameYear ? { month: "long" } : { month: "long", year: "numeric" };
  const month = new Intl.DateTimeFormat(DATE_TAGS[locale], options).format(then);
  return t((d) => d.collection.browseDustSince, { month });
}
