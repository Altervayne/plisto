/*
 * The rows the karaoke lyric box shows around the current line: the previous line and up to three next-up
 * lines. Instrumental gaps never show as either; they only ever show as the current line.
 */

// -- Type Imports --
import type { LyricRow, LyricsTimeline } from "./lyricsTimeline";

/** How many next-up lines the box lists. */
export const NEXT_COUNT = 3;

export interface BoxRows {
  prev: LyricRow | null;
  current: LyricRow | null;
  next: LyricRow[];
}

/** The box rows around `row`; -1 (before the first line) has no previous or current line. */
export function boxRows(timeline: LyricsTimeline, row: number): BoxRows {
  const { rows } = timeline;
  let prev: LyricRow | null = null;
  for (let i = row - 1; i >= 0; i--) {
    if (!rows[i].gap) {
      prev = rows[i];
      break;
    }
  }
  const next: LyricRow[] = [];
  for (let i = row + 1; i < rows.length && next.length < NEXT_COUNT; i++) {
    if (!rows[i].gap) next.push(rows[i]);
  }
  return { prev, current: row >= 0 ? (rows[row] ?? null) : null, next };
}
