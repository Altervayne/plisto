/*
 * The calendar math of On this day: the date a year before another, the unix window of a local day, and
 * the date a play log a year old first has a day to show. Pure and in the PC's local time. 29 February
 * has no counterpart in other years and falls back to the 28th.
 */

// -- Type Imports --
import type { LocalDay } from "../../../types";

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** The same calendar date in `year`, 29 February read as the 28th where the year has no 29th. */
function inYear(day: LocalDay, year: number): LocalDay {
  const fallback = day.month === 2 && day.day === 29 && !isLeap(year);
  return { year, month: day.month, day: fallback ? 28 : day.day };
}

/** The local calendar day of a date. */
export function localDayOf(date: Date): LocalDay {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

/** This calendar date a year ago. */
export function onThisDayDate(now: Date): LocalDay {
  const today = localDayOf(now);
  return inYear(today, today.year - 1);
}

/** The same calendar date a year later. */
export function yearAfter(day: LocalDay): LocalDay {
  return inYear(day, day.year + 1);
}

/** The window `[from, to)` in unix seconds from one local midnight to the next. */
export function dayWindow(day: LocalDay): { from: number; to: number } {
  const from = new Date(day.year, day.month - 1, day.day).getTime();
  const to = new Date(day.year, day.month - 1, day.day + 1).getTime();
  return { from: Math.floor(from / 1000), to: Math.floor(to / 1000) };
}

/** Whether `a` is the same day as `b` or earlier. */
export function dayOnOrBefore(a: LocalDay, b: LocalDay): boolean {
  return a.year !== b.year ? a.year < b.year : a.month !== b.month ? a.month < b.month : a.day <= b.day;
}
