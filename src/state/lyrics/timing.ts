/*
 * Timing mode's stamping, pure over the draft model. The list holds the lines with text or a stamp; a
 * blank untimed line is a stanza break, drawn as space before the next line. The highlighted line is an
 * index into that list. A stamp is file time, the play head plus the draft's offset, since a line shows
 * at its stamp minus the offset. Every edit goes through the draft model, so it is one undo step and a
 * line never touched stays byte for byte.
 */

// -- Utils Imports --
import { insertGap, rowLines, setOffset, stampRow } from "../../lib/lyrics/draftModel";

// -- Type Imports --
import type { DraftModel } from "../../lib/lyrics/draftModel";
import type { LyricsLine } from "../../types";

/** How far Alt+Up and Alt+Down move a line. */
export const NUDGE_MS = 100;

/** How far one press of an offset button moves the whole song. */
export const OFFSET_STEP_MS = 100;

/** One line of the timing list: its draft row, the line, and whether a stanza break comes before it. */
export interface TimingRow {
  row: number;
  line: LyricsLine;
  breakBefore: boolean;
}

/** The lines Timing mode lists, in order. */
export function timingRows(model: DraftModel): TimingRow[] {
  const out: TimingRow[] = [];
  let pendingBreak = false;
  rowLines(model).forEach((line, row) => {
    if (line.stamps.length === 0 && line.text.trim() === "") {
      pendingBreak = out.length > 0;
      return;
    }
    out.push({ row, line, breakBefore: pendingBreak });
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

// The draft row the highlight moves to after `at`: the next listed line, or past the last row.
function rowAfter(model: DraftModel, rows: readonly TimingRow[], at: number): number {
  return at + 1 < rows.length ? rows[at + 1].row : rowLines(model).length;
}

/** Enter: stamps the highlighted line at the play head and moves the highlight to the next line. */
export function stampLine(model: DraftModel, rows: readonly TimingRow[], at: number, playMs: number): DraftModel {
  if (at < 0 || at >= rows.length) return model;
  return stampRow(model, rows[at].row, fileStamp(playMs, model.offsetMs), rowAfter(model, rows, at));
}

/** Shift+Enter: an empty line stamped at the play head, placed at its time; the highlighted line stays highlighted. */
export function stampGap(model: DraftModel, rows: readonly TimingRow[], at: number, playMs: number): DraftModel {
  const row = at < rows.length ? rows[at].row : rowLines(model).length;
  return insertGap(model, row, fileStamp(playMs, model.offsetMs));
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
  const row = at < rows.length ? rows[at].row : rowLines(model).length;
  return setOffset(model, model.offsetMs + deltaMs, row);
}
