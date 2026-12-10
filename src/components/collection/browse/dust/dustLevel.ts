/*
 * How much dust a record carries: none under three months unplayed, light from three, heavy from twelve,
 * eased between. The age counts from the latest of the record's last play, its filing, the start of the
 * play log and the last whole-log reset, so dust never stands for time Plisto was not counting. Pure,
 * with the clock handed in.
 */

// -- Type Imports --
import type { AlbumRow } from "../../../../types";

const MONTH_SECS = 30.4375 * 86400;

export const DUST = {
  /** Months unplayed before the first, light dust. */
  lightMonths: 3,
  /** Months unplayed for the heaviest dust. */
  heavyMonths: 12,
  /** The level light dust starts at; it eases up to 1 at the heavy mark. */
  lightLevel: 0.35,
} as const;

/** The play log's floors: its first play and its last whole-log reset, unix seconds, null when absent. */
export interface DustFloors {
  logStart: number | null;
  lastReset: number | null;
}

/**
 * The moment a record's dust counts from, or null when there is no play log to judge it by.
 * `lastPlayed` is the latest play of any of its tracks.
 */
export function dustSince(lastPlayed: number | null, createdAt: number, floors: DustFloors): number | null {
  if (floors.logStart == null) return null;
  return Math.max(lastPlayed ?? 0, createdAt, floors.logStart, floors.lastReset ?? 0);
}

/** The dust at `now`, from 0 (clean) through `DUST.lightLevel` (light) to 1 (heavy). */
export function dustLevel(since: number | null, now: number): number {
  if (since == null) return 0;
  const light = DUST.lightMonths * MONTH_SECS;
  const heavy = DUST.heavyMonths * MONTH_SECS;
  const age = now - since;
  if (age < light) return 0;
  const k = Math.min(1, (age - light) / (heavy - light));
  const eased = k * k * (3 - 2 * k);
  return DUST.lightLevel + (1 - DUST.lightLevel) * eased;
}

/** What a shelf needs to show dust: each record's level and the wipe that Play starts. */
export interface ShelfDust {
  /** The record's dust as it was before any wipe, 0 to 1. */
  level: (album: AlbumRow) => number;
  /** Play wiped the record this visit: its dust lifts off and stays off. */
  wiped: (albumId: number) => boolean;
  /** Wipes the record, as Play starts it. */
  wipe: (albumId: number) => void;
}
