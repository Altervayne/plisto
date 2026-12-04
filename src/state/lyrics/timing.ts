/*
 * Timing mode's stamping, pure over the draft model. The list holds the lines with text or a stamp; a
 * blank untimed line is a stanza break, drawn as space before the next line. A gap that ends the line
 * before it is folded into that line as its end and not listed. The highlighted line is an index into
 * that list. A stamp is file time, the play head plus the draft's offset, since a line shows at its
 * stamp minus the offset. Every edit goes through the draft model, so it is one undo step and a line
 * never touched stays byte for byte.
 */

// -- Utils Imports --
import {
  clearEnd,
  endOf,
  endRange,
  endTarget,
  insertGap,
  rowLines,
  setOffset,
  stampEnd,
  stampRow,
} from "../../lib/lyrics/draftModel";

// -- Type Imports --
import type { DraftModel, UndoStep } from "../../lib/lyrics/draftModel";
import type { LyricsLine } from "../../types";

/** How far Alt+Up and Alt+Down move a line, and Alt+Shift+Up and Alt+Shift+Down its end. */
export const NUDGE_MS = 100;

/** How far one press of an offset button moves the whole song. */
export const OFFSET_STEP_MS = 100;

/** The least play time a held Enter must cover to end the line; a shorter press is a tap. */
export const HOLD_MIN_MS = 300;

/** The finest step the file writes, the least room an end keeps from the stamps around it. */
const STAMP_STEP_MS = 10;

/**
 * One line of the timing list: its draft row, the line, whether a stanza break comes before it, and its
 * end, the folded gap's draft row and stamp.
 */
export interface TimingRow {
  row: number;
  line: LyricsLine;
  breakBefore: boolean;
  end: { row: number; ms: number } | null;
}

/** The lines Timing mode lists, in order. */
export function timingRows(model: DraftModel): TimingRow[] {
  const out: TimingRow[] = [];
  const lines = rowLines(model);
  let pendingBreak = false;
  let folded = -1;
  lines.forEach((line, row) => {
    if (row === folded) return;
    if (line.stamps.length === 0 && line.text.trim() === "") {
      pendingBreak = out.length > 0;
      return;
    }
    const end = endOf(model, row) == null ? null : { row: row + 1, ms: lines[row + 1].stamps[0] };
    if (end) folded = end.row;
    out.push({ row, line, breakBefore: pendingBreak, end });
    pendingBreak = false;
  });
  return out;
}

/** The stamp for a line heard at `playMs`, rounded to the hundredth the file writes, never below 0. */
export function fileStamp(playMs: number, offsetMs: number): number {
  return Math.max(0, Math.round((playMs + offsetMs) / 10) * 10);
}

/** The play time a stamp shows at. */
export function playTimeOf(stampMs: number, offsetMs: number): number {
  return stampMs - offsetMs;
}

/** Where timing starts: the first line with no stamp, else the first line. */
export function firstUntimed(rows: readonly TimingRow[]): number {
  const at = rows.findIndex((r) => r.line.stamps.length === 0);
  return at < 0 ? 0 : at;
}

/** The list index of draft row `row`, or of the next listed line after it; the list's end past the last. */
export function indexOfRow(rows: readonly TimingRow[], row: number): number {
  const at = rows.findIndex((r) => r.row >= row);
  return at < 0 ? rows.length : at;
}

// The draft row the highlight is on: the listed line at `at`, or past the last row.
function highlightedRow(model: DraftModel, rows: readonly TimingRow[], at: number): number {
  return at < rows.length ? rows[at].row : rowLines(model).length;
}

// The draft row the highlight moves to after `at`: the next listed line, or past the last row.
function rowAfter(model: DraftModel, rows: readonly TimingRow[], at: number): number {
  return highlightedRow(model, rows, at + 1);
}

/** Enter: stamps the highlighted line at the play head and moves the highlight to the next line. */
export function stampLine(model: DraftModel, rows: readonly TimingRow[], at: number, playMs: number): DraftModel {
  if (at < 0 || at >= rows.length) return model;
  return stampRow(model, rows[at].row, fileStamp(playMs, model.offsetMs), rowAfter(model, rows, at));
}

/**
 * Shift+Enter: ends the line sounding at the play head there, or, with no line to end, places a gap at
 * its time. The highlighted line stays highlighted.
 */
export function stampGap(model: DraftModel, rows: readonly TimingRow[], at: number, playMs: number): DraftModel {
  const row = highlightedRow(model, rows, at);
  const ms = fileStamp(playMs, model.offsetMs);
  const target = endTarget(model, ms);
  if (target != null) return stampEnd(model, target, ms, row);
  return insertGap(model, row, ms);
}

/** Whether a held Enter covered enough play time to end its line. */
export function holdEnds(startPlayMs: number, endPlayMs: number): boolean {
  return endPlayMs - startPlayMs >= HOLD_MIN_MS;
}

/**
 * A held Enter let go: ends draft row `row`, the line its press stamped, at `playMs`. `merge` is the undo
 * step the press pushed: the end joins it while it is still the last step. The highlight stays where it is.
 */
export function stampLineEnd(
  model: DraftModel,
  rows: readonly TimingRow[],
  at: number,
  row: number,
  playMs: number,
  merge: UndoStep | null,
): DraftModel {
  return stampEnd(model, row, fileStamp(playMs, model.offsetMs), highlightedRow(model, rows, at), merge);
}

/** Alt+Shift+Up and Alt+Shift+Down: moves the highlighted line's end, kept after its start and before the next line. */
export function nudgeEnd(model: DraftModel, rows: readonly TimingRow[], at: number, deltaMs: number): DraftModel {
  const target = rows[at];
  if (!target?.end) return model;
  const range = endRange(model, target.row);
  if (!range) return model;
  let ms = Math.max(range.from + STAMP_STEP_MS, target.end.ms + deltaMs);
  if (range.to != null) ms = Math.min(range.to - STAMP_STEP_MS, ms);
  return stampEnd(model, target.row, ms);
}

/** Delete: clears the highlighted line's end, or removes the highlighted gap. */
export function clearLineEnd(model: DraftModel, rows: readonly TimingRow[], at: number): DraftModel {
  const target = rows[at];
  return target ? clearEnd(model, target.row) : model;
}

/** Backspace: the highlight moves up a line, so the next Enter stamps it again. */
export function stepBack(at: number): number {
  return Math.max(0, at - 1);
}

/** Alt+Up and Alt+Down: moves the highlighted line's stamp by `deltaMs`, never below 0. An untimed line stays. */
export function nudgeLine(model: DraftModel, rows: readonly TimingRow[], at: number, deltaMs: number): DraftModel {
  const target = rows[at];
  if (!target || target.line.stamps.length === 0) return model;
  return stampRow(model, target.row, Math.max(0, target.line.stamps[0] + deltaMs), target.row);
}

/** "Offset, whole song": moves the draft's offset by `deltaMs`, keeping the highlight where it is. */
export function nudgeOffset(model: DraftModel, rows: readonly TimingRow[], at: number, deltaMs: number): DraftModel {
  return setOffset(model, model.offsetMs + deltaMs, highlightedRow(model, rows, at));
}
