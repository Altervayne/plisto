/*
 * Which years the History door offers. Pure: the year list and the date go in, the door's shape comes
 * out. A year appears once it has plays, so in January the door still points at the year just ended; the
 * current year joins the menu when it has plays of its own.
 */

// -- Type Imports --
import type { YearSummary } from "../../types";

/** The calendar year of a date, in local time. */
export function currentYear(now: Date): number {
  return now.getFullYear();
}

/**
 * The door's shape: one year is a plain button, several are a menu. `years` runs newest first;
 * `target` is the year a plain press opens, the newest with plays (the current year, sealed, with none).
 */
export interface DoorModel {
  kind: "year" | "menu";
  years: number[];
  target: number;
}

/** Builds the door from the year list. A year with no plays is left out, the current one included. */
export function doorModel(list: readonly YearSummary[], now: Date): DoorModel {
  const years = list
    .filter((entry) => entry.plays > 0)
    .map((entry) => entry.year)
    .sort((a, b) => b - a);
  if (years.length === 0) {
    const year = currentYear(now);
    return { kind: "year", years: [year], target: year };
  }
  return { kind: years.length > 1 ? "menu" : "year", years, target: years[0]! };
}

/** The year switch on the page, oldest first, or null when the page has no other year to switch to. */
export function switchYears(door: DoorModel): number[] | null {
  return door.years.length > 1 ? [...door.years].reverse() : null;
}

/** Whether a menu entry reads "so far": the year is still running. */
export function isRunning(year: number, now: Date): boolean {
  return year === currentYear(now);
}
