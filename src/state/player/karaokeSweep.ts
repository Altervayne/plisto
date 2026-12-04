/*
 * The karaoke sweep of one lyric line: the span each word fills over, and how far along it is at a play
 * position. A line with word stamps (an enhanced file) sweeps each word from its own stamp. Any other line
 * is spread by characters over the time to its end, or else to the next line, and a word without a stamp
 * inside a stamped line takes a character-weighted share of the gap around it. Pure: the caller passes the
 * position.
 */

// -- Type Imports --
import type { LyricsDoc, LyricsLine } from "../../types";
import type { LyricsTimeline } from "./lyricsTimeline";

/** One word of a line and the display times, in ms, it fills over. */
export interface SweepWord {
  text: string;
  from: number;
  to: number;
}

/** How long the last line of a file, which has no next stamp, takes to fill. */
export const LAST_LINE_MS = 4000;

/** The display times of the words of a line, or an empty list when the line has none to show. */
export function buildSweep(
  line: LyricsLine,
  rowStartMs: number,
  endMs: number | null,
  offsetMs: number,
): SweepWord[] {
  const stamped = line.words.some((w) => w.time_ms != null);
  // A stamp in the file maps to its display time; a repeated line shifts its words with the stamp it shows at.
  const shift = rowStartMs - ((line.stamps[0] ?? rowStartMs + offsetMs) - offsetMs);
  const show = (ms: number) => ms - offsetMs + shift;

  let texts: string[];
  let starts: Array<number | null>;
  let end = endMs ?? rowStartMs + LAST_LINE_MS;
  if (stamped) {
    // A closing marker with nothing after it ends the last word.
    const closing = line.words[line.words.length - 1];
    if (closing.text === "" && closing.time_ms != null) end = show(closing.time_ms);
    // An empty marker after a word ends that word, as a marker before a space does.
    const shown = line.words.findIndex((w) => w.text !== "");
    const segments = line.words.filter(
      (w, i) => w.text !== "" || (w.time_ms != null && shown >= 0 && i > shown && i < line.words.length - 1),
    );
    texts = segments.map((w) => w.text);
    starts = segments.map((w) => (w.time_ms == null ? null : show(w.time_ms)));
  } else {
    texts = line.text.match(/\s*\S+\s*/g) ?? [];
    starts = texts.map(() => null);
  }
  if (texts.length === 0) return [];

  if (starts[0] == null) starts[0] = rowStartMs;
  // Stamps never run backwards: a word cannot start before the one ahead of it.
  let floor = starts[0];
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    if (s != null) {
      floor = Math.max(floor, s);
      starts[i] = floor;
    }
  }
  end = Math.max(end, floor);

  const times = spreadUnstamped(texts, starts as Array<number | null>, end);
  return texts.map((text, i) => ({ text, from: times[i], to: i + 1 < texts.length ? times[i + 1] : end }));
}

/** Fills each run of unstamped words, and the stamped word before it, by character share. */
function spreadUnstamped(texts: string[], starts: Array<number | null>, end: number): number[] {
  const out = starts.map((s) => s ?? 0);
  let a = 0;
  while (a < texts.length) {
    let b = a + 1;
    while (b < texts.length && starts[b] == null) b++;
    if (b - a > 1) {
      const bound = b < texts.length ? (starts[b] as number) : end;
      const span = bound - out[a];
      const total = texts.slice(a, b).reduce((sum, t) => sum + Math.max(1, t.length), 0);
      let acc = 0;
      for (let i = a; i < b; i++) {
        out[i] = out[a] + (span * acc) / total;
        acc += Math.max(1, texts[i].length);
      }
    }
    a = b;
  }
  return out;
}

/** The sweep of a timeline row; empty for an unstamped row, a gap, or a row with no text. */
export function sweepOfRow(doc: LyricsDoc, timeline: LyricsTimeline, row: number): SweepWord[] {
  const r = timeline.rows[row];
  if (!r || r.timeMs == null || r.gap) return [];
  const next = timeline.rows.slice(row + 1).find((x) => x.timeMs != null);
  return buildSweep(doc.lines[r.line], r.timeMs, r.endMs ?? next?.timeMs ?? null, doc.offset_ms);
}

/** How far each word is filled at `posMs`, 0 to 1. Under reduced motion every word is whole. */
export function sweepProgress(words: SweepWord[], posMs: number, reduced: boolean): number[] {
  return words.map((w) => {
    if (reduced) return 1;
    if (w.to <= w.from) return posMs >= w.from ? 1 : 0;
    return Math.min(1, Math.max(0, (posMs - w.from) / (w.to - w.from)));
  });
}
