/*
 * The display order of a synced lyrics document. A line shows at its stamp minus the file's offset, and a
 * line with several stamps shows once per stamp, so a repeated chorus line appears at each of its times.
 * Rows are sorted by display time whatever the file order; ties keep file order. An unstamped line of a
 * synced file shows after the line it follows in the file and has no time of its own. Tag lines and blank
 * unstamped lines are not shown. A timed line with no text is an instrumental gap.
 */

// -- Type Imports --
import type { LyricsDoc } from "../../types";

export interface LyricRow {
  key: string;
  /** The index of the document line this row shows. */
  line: number;
  text: string;
  /** Display time in ms, or null for an unstamped line. */
  timeMs: number | null;
  gap: boolean;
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
  const entries: Array<{ sort: number; seq: number; line: number; timeMs: number | null; text: string }> = [];
  // The display time an unstamped line sorts at: that of the stamped line before it in the file.
  let anchor = Number.NEGATIVE_INFINITY;
  let seq = 0;
  doc.lines.forEach((line, i) => {
    if (line.tag) return;
    if (line.stamps.length === 0) {
      if (line.text.trim() === "") return;
      entries.push({ sort: anchor, seq: seq++, line: i, timeMs: null, text: line.text });
      return;
    }
    const shown = line.stamps.map((stamp) => stamp - doc.offset_ms);
    for (const timeMs of shown) entries.push({ sort: timeMs, seq: seq++, line: i, timeMs, text: line.text });
    anchor = Math.min(...shown);
  });
  entries.sort((a, b) => a.sort - b.sort || a.seq - b.seq);

  const rows: LyricRow[] = [];
  const times: number[] = [];
  const timedRows: number[] = [];
  for (const e of entries) {
    if (e.timeMs != null) {
      times.push(e.timeMs);
      timedRows.push(rows.length);
    }
    rows.push({
      key: `${e.line}:${e.seq}`,
      line: e.line,
      text: e.text,
      timeMs: e.timeMs,
      gap: e.timeMs != null && e.text.trim() === "",
    });
  }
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
