/*
 * The display order of a synced lyrics document. A line shows at its stamp minus the file's offset, and a
 * line with several stamps shows once per stamp, so a repeated chorus line appears at each of its times.
 * Rows are sorted by display time whatever the file order; ties keep file order. An unstamped line of a
 * synced file shows after the line it follows in the file and has no time of its own. Tag lines and blank
 * unstamped lines are not shown. A timed line with no text is an instrumental gap. A gap with one stamp
 * right after a line with one stamp, later than it, is that line's end. A gap shorter than `GAP_DOTS_MS`
 * to the next timed row is a breath, not a row, so the line before it stays current; a longer one, or one
 * with nothing after it, shows as a gap row.
 */

// -- Utils Imports --
import { isGapLine } from "../../lib/lyrics/draftModel";

// -- Type Imports --
import type { LyricsDoc } from "../../types";

/** The shortest pause shown as a gap row. */
export const GAP_DOTS_MS = 3000;

export interface LyricRow {
  key: string;
  /** The index of the document line this row shows. */
  line: number;
  text: string;
  /** Display time in ms, or null for an unstamped line. */
  timeMs: number | null;
  gap: boolean;
  /** Display time the line ends at, from the gap right after it; null when the next line ends it. */
  endMs: number | null;
}

export interface LyricsTimeline {
  rows: LyricRow[];
  /** The display times of the timed rows, ascending. */
  times: number[];
  /** The row index of each entry of `times`. */
  timedRows: number[];
}

/** Builds the display rows of a document. */
export function buildTimeline(doc: LyricsDoc): LyricsTimeline {
  // `single`: the line has exactly one stamp, the only kind an end joins.
  const entries: Array<{
    sort: number;
    seq: number;
    line: number;
    timeMs: number | null;
    text: string;
    gap: boolean;
    single: boolean;
  }> = [];
  // The display time an unstamped line sorts at: that of the stamped line before it in the file.
  let anchor = Number.NEGATIVE_INFINITY;
  let seq = 0;
  doc.lines.forEach((line, i) => {
    if (line.tag) return;
    if (line.stamps.length === 0) {
      if (line.text.trim() === "") return;
      entries.push({ sort: anchor, seq: seq++, line: i, timeMs: null, text: line.text, gap: false, single: false });
      return;
    }
    const shown = line.stamps.map((stamp) => stamp - doc.offset_ms);
    const gap = isGapLine(line);
    const single = shown.length === 1;
    for (const timeMs of shown) {
      entries.push({ sort: timeMs, seq: seq++, line: i, timeMs, text: line.text, gap, single });
    }
    anchor = Math.min(...shown);
  });
  entries.sort((a, b) => a.sort - b.sort || a.seq - b.seq);

  const rows: LyricRow[] = [];
  const times: number[] = [];
  const timedRows: number[] = [];
  // The row of the entry before and whether its line has one stamp; null when that entry was a dropped gap.
  let prev: LyricRow | null = null;
  let prevSingle = false;
  entries.forEach((e, i) => {
    if (e.gap && e.timeMs != null) {
      const ends = prev && prevSingle && e.single && !prev.gap && prev.timeMs != null && prev.timeMs < e.timeMs;
      if (ends && prev) prev.endMs = e.timeMs;
      const next = entries.slice(i + 1).find((x) => x.timeMs != null);
      if (next?.timeMs != null && next.timeMs - e.timeMs < GAP_DOTS_MS) {
        prev = null;
        return;
      }
    }
    const row: LyricRow = {
      key: `${e.line}:${e.seq}`,
      line: e.line,
      text: e.text,
      timeMs: e.timeMs,
      gap: e.gap,
      endMs: null,
    };
    if (e.timeMs != null) {
      times.push(e.timeMs);
      timedRows.push(rows.length);
    }
    rows.push(row);
    prev = row;
    prevSingle = e.single;
  });
  return { rows, times, timedRows };
}

/** The index in `times` of the last entry at or before `posMs`, -1 before the first. */
function entryAt(times: number[], posMs: number): number {
  let lo = 0;
  let hi = times.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= posMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** The row playing at `posMs`: the last timed row at or before it, -1 before the first line. */
export function lineAt(timeline: LyricsTimeline, posMs: number): number {
  const entry = entryAt(timeline.times, posMs);
  return entry < 0 ? -1 : timeline.timedRows[entry];
}

/** The ms from `posMs` until the next line starts, or null after the last one. */
export function nextLineIn(timeline: LyricsTimeline, posMs: number): number | null {
  const next = entryAt(timeline.times, posMs) + 1;
  return next < timeline.times.length ? timeline.times[next] - posMs : null;
}
