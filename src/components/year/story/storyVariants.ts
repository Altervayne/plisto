/*
 * Which way each story line leans: a night owl or an early riser, a runaway favourite or a close race,
 * a generous critic or a strict one. Pure choices over the step figures, tested apart from the copy.
 */

// -- Type Imports --
import type { DecadeRow } from "./storySteps";

/** The top album's share of all plays from which it reads as furniture. */
export const FURNITURE_SHARE = 1 / 3;
/** The runner-up's plays, as a share of the top album's, from which the race reads as close. */
export const CLOSE_RACE = 0.8;
/** The late-night share of plays from which the clock reads as a night owl's. */
export const LATE_SHARE = 0.3;
/** The share of five-star ratings from which the critic reads as generous. */
export const GENEROUS_SHARE = 0.25;
/** A top decade at most this many years before the year reads as recent music. */
const RECENT_YEARS = 10;

export type ClockVariant = "late" | "early" | "evening" | "day";

/** How the busiest hour reads: a night owl first, then by the hour itself. */
export function clockVariant(peak: number, late: number): ClockVariant {
  if (late >= LATE_SHARE || peak >= 22 || peak < 4) return "late";
  if (peak < 11) return "early";
  if (peak >= 17) return "evening";
  return "day";
}

export type TopAlbumVariant = "furniture" | "race" | "plain";

/** A runaway favourite, a close race with the runner-up, or neither. */
export function topAlbumVariant(share: number, plays: number, runnerUp: number): TopAlbumVariant {
  if (share >= FURNITURE_SHARE) return "furniture";
  if (runnerUp > 0 && runnerUp >= plays * CLOSE_RACE) return "race";
  return "plain";
}

export type HeartsVariant = "generous" | "strict" | "heartsOnly";

/** Hearts with no stars, or the stars' leaning: generous when five stars are common. */
export function heartsVariant(stars: readonly number[]): HeartsVariant {
  const rated = stars.reduce((sum, n) => sum + n, 0);
  if (rated === 0) return "heartsOnly";
  return (stars[4] ?? 0) / rated >= GENEROUS_SHARE ? "generous" : "strict";
}

export type AddedVariant = "only" | "allOneDay" | "first";

/** The only album new this year, all of them on one day, or the first of several. */
export function addedVariant(albumsAdded: number, sameDay: number): AddedVariant {
  if (albumsAdded <= 1) return "only";
  return sameDay >= albumsAdded ? "allOneDay" : "first";
}

/** Whether the year's top decade is recent music for that year. */
export function recentDecade(decade: number, year: number): boolean {
  return decade + 10 > year - RECENT_YEARS;
}

/** The decade with the most plays, then the runner-up; the folded row never counts. */
export function leadingDecades(rows: readonly DecadeRow[]): { top: DecadeRow; second: DecadeRow | null } | null {
  const named = rows.filter((r) => r.decade != null).sort((a, b) => b.plays - a.plays);
  return named.length > 0 ? { top: named[0], second: named[1] ?? null } : null;
}
