/*
 * The dated lines the Home boxes give a track: when it was last played ("March", or "January 2026" from
 * ten months back) and when it joined the library ("Added today", "Added Nov 26"). Pure over unix
 * seconds with the clock injected. Month names come from Intl, which gives French in lower case. The
 * sleeve back reads its days here too: a plain date, or the weekday within the last week.
 */

// -- Type Imports --
import type { Locale } from "./types";
import type { Translate } from "./index";

/** From this many whole months back, a month alone is ambiguous across years, so it carries its year. */
const YEAR_FROM_MONTHS = 10;

/** Whole calendar months from `then` back to `now`, by local month. */
function monthsBack(then: Date, now: Date): number {
  return (now.getFullYear() - then.getFullYear()) * 12 + (now.getMonth() - then.getMonth());
}

/** "last played in March", or "last played in January 2026" from ten months back. */
export function lastPlayedText(t: Translate, locale: Locale, lastPlayedAt: number, nowMs: number): string {
  const then = new Date(lastPlayedAt * 1000);
  const withYear = monthsBack(then, new Date(nowMs)) >= YEAR_FROM_MONTHS;
  const month = new Intl.DateTimeFormat(locale, withYear ? { month: "long", year: "numeric" } : { month: "long" }).format(then);
  return t((d) => d.home.rediscover.lastPlayed, { month });
}

/** Local midnight of a date, for whole-day comparison. */
function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "Added today", "Added yesterday", else "Added Nov 26" (the year joins when it is not this one). */
export function addedText(t: Translate, locale: Locale, addedAt: number, nowMs: number): string {
  const then = new Date(addedAt * 1000);
  const now = new Date(nowMs);
  const dayMs = 24 * 60 * 60 * 1000;
  // Round: a day across a clock change is 23 or 25 hours.
  const days = Math.round((dayStart(now) - dayStart(then)) / dayMs);
  if (days === 0) return t((d) => d.home.recentlyAdded.today);
  if (days === 1) return t((d) => d.home.recentlyAdded.yesterday);
  const sameYear = then.getFullYear() === now.getFullYear();
  const date = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(then);
  return t((d) => d.home.recentlyAdded.on, { date });
}

// English dates read day first: "14 Mar 2024".
const DATE_TAGS: Record<Locale, string> = { en: "en-GB", fr: "fr-FR" };

/** "14 Mar 2024" ("14 mars 2024" in French). */
export function dayText(locale: Locale, at: number): string {
  return new Intl.DateTimeFormat(DATE_TAGS[locale], { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(at * 1000),
  );
}

/** Days back under which a date reads as its weekday. */
const WEEKDAY_DAYS = 7;

/** The weekday ("Thursday") within the last week, else the date as `dayText` writes it. */
export function recentDayText(locale: Locale, at: number, nowMs: number): string {
  const then = new Date(at * 1000);
  const days = Math.round((dayStart(new Date(nowMs)) - dayStart(then)) / (24 * 60 * 60 * 1000));
  if (days >= 0 && days < WEEKDAY_DAYS) {
    return new Intl.DateTimeFormat(DATE_TAGS[locale], { weekday: "long" }).format(then);
  }
  return dayText(locale, at);
}
