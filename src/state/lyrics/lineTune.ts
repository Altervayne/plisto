/*
 * The line tuner's rules, pure over the draft model, in file time throughout. A tuned start or end is
 * clamped between the stamps around it, so the tuner never reorders lines; Enter and the list nudges stay
 * unclamped. A stop is the bound a request ran into, with the stamp that set it, so the view can mark it
 * and say why. Every edit goes through `stampRow` / `stampEnd`, so the lines left alone stay the file's
 * own objects and save byte for byte.
 *
 * A start bound reads every other stamp in the song by time, not by row, so out-of-order lines hold too.
 * A gap's stamp may be met (a line can start where the last one ends); a line's stamp keeps one step of
 * room. A line's word stamps travel with its start, so its first and last word stamps narrow how far it
 * goes. Word times held outside the file (seeds, a pending end) come in as `held`, offsets from the start,
 * and narrow it the same way. A line already outside its bounds (a file stamped that way) may move back
 * toward them, never further out.
 *
 * A drag or a burst of nudges is one undo step: its first edit reports the step it pushed, and each later
 * edit passes that step as `merge`. The draft folds an edit into it only while it is still the last step.
 */

// -- Utils Imports --
import {
  clearEnd,
  endOf,
  endRange,
  isGapLine,
  lyricRows,
  pushedStep,
  stampEnd,
  stampRow,
} from "../../lib/lyrics/draftModel";
import { marksOf } from "../../lib/lyrics/wordMarks";

// -- Type Imports --
import type { DraftModel, UndoStep } from "../../lib/lyrics/draftModel";

/** The finest step the file writes; the tuner snaps to it and keeps it as room from a neighbour. */
const STEP_MS = 10;

/** How close two nudges of one control must come to count as one burst, one undo step. */
export const BURST_MS = 700;

/** How far after the start Add end places an end, room allowing. */
const ADD_END_MS = 3500;

/** The room Add end leaves before the next stamp. */
const ADD_END_ROOM_MS = 200;

/** The song end while its length is not known: 99:59.99, the last stamp with a two-digit minute. */
const MAX_STAMP_MS = 5999990;

/** What stops a start or an end, or a dragged word boundary (the word before or after it). */
export type StopWhy =
  | "prevEnd"
  | "prevStart"
  | "songStart"
  | "nextStart"
  | "ownEnd"
  | "ownStart"
  | "songEnd"
  | "prevWordStart"
  | "prevWordEnd"
  | "nextWord"
  | "ownWordEnd";

/** One bound: the furthest a time may go (`ms`), the stamp that sets it (`at`), and what that stamp is. */
export interface Bound {
  ms: number;
  at: number;
  why: StopWhy;
}

/** The range a start or an end may take, both bounds included. */
export interface Bounds {
  min: Bound;
  max: Bound;
}

/**
 * The result of a tuning edit: the draft, the bound the request was held at, if any, and the undo step
 * the edit pushed, null when it pushed none (no change, or folded into `merge`).
 */
export interface Tuned {
  model: DraftModel;
  stop: Bound | null;
  step: UndoStep | null;
}

/**
 * How a tuning edit reads the song: `durationMs` is the song's play length, 0 or less while unknown.
 * `merge` is the step the same gesture's first edit pushed.
 */
export interface TuneOptions {
  durationMs: number;
  merge?: UndoStep | null;
  /** Word times not in the file that move with the start, as offsets from it. */
  held?: readonly number[];
}

/**
 * What the tuner draws around a line: its start, where it stops sounding (its end, else the next stamp or
 * the song end, an open run), and the stamps on either side.
 */
export interface LineSpan {
  startMs: number | null;
  endMs: number | null;
  openRun: boolean;
  prev: { at: number; why: "prevEnd" | "prevStart" } | null;
  nextMs: number | null;
}

/** The last nudge of a burst: which control, on which row, when, and the step the burst pushed. */
export interface Burst {
  key: string;
  row: number;
  at: number;
  step: UndoStep;
}

const snap = (ms: number) => Math.round(ms / STEP_MS) * STEP_MS;

// The song in file time: a stamp shows at itself minus the offset, so play time 0 to the length is the
// offset to the length plus the offset.
function songOf(model: DraftModel, durationMs: number): { start: number; end: number } {
  const start = Math.max(0, Math.ceil(model.offsetMs / STEP_MS) * STEP_MS);
  if (durationMs <= 0) return { start, end: MAX_STAMP_MS };
  return { start, end: Math.floor((durationMs + model.offsetMs) / STEP_MS) * STEP_MS };
}

// The row's first stamp, null when it has none or the row is past the last.
function startOf(model: DraftModel, row: number): number | null {
  const rows = lyricRows(model);
  if (row < 0 || row >= rows.length) return null;
  return model.entries[rows[row]].line.stamps[0] ?? null;
}

// The stamp of the row's end, null with none.
function endStampOf(model: DraftModel, row: number): number | null {
  const end = endOf(model, row);
  return end == null ? null : model.entries[end].line.stamps[0];
}

// The row a gap row ends, null when it is not a line's end.
function ownerOf(model: DraftModel, row: number): number | null {
  return row > 0 && endOf(model, row - 1) === lyricRows(model)[row] ? row - 1 : null;
}

// The nearest stamps below and above `ms` among every stamp but the row's first and its end. A stamp at
// `ms` itself counts as below when its line comes earlier in the file, above when later.
function around(model: DraftModel, row: number, ms: number) {
  const rows = lyricRows(model);
  const own = rows[row];
  const end = endOf(model, row);
  let below: { at: number; gap: boolean } | null = null;
  let above: number | null = null;
  for (const i of rows) {
    if (i === end) continue;
    const { line } = model.entries[i];
    const stamps = i === own ? line.stamps.slice(1) : line.stamps;
    for (const at of stamps) {
      const lower = at < ms || (at === ms && i < own);
      if (lower && (below == null || at >= below.at)) below = { at, gap: isGapLine(line) };
      if (!lower && (above == null || at < above)) above = at;
    }
  }
  return { below, above, end: endStampOf(model, row) };
}

// The row's earliest and latest word stamps, with the held ones read from `start`; null with none.
function markSpan(
  model: DraftModel,
  row: number,
  start: number | null,
  held: readonly number[] = [],
): { first: number; last: number } | null {
  const marks = marksOf(model.entries[lyricRows(model)[row]].line).map((m) => m.ms);
  if (start != null) marks.push(...held.map((d) => start + d));
  return marks.length === 0 ? null : { first: Math.min(...marks), last: Math.max(...marks) };
}

function startBoundsOf(
  model: DraftModel,
  row: number,
  durationMs: number,
  withEnd: boolean,
  held: readonly number[] = [],
): Bounds {
  const song = songOf(model, durationMs);
  const songStart: Bound = { ms: song.start, at: song.start, why: "songStart" };
  const songEnd: Bound = { ms: song.end, at: song.end, why: "songEnd" };
  const start = startOf(model, row);
  if (start == null) return { min: songStart, max: songEnd };
  const { below, above, end } = around(model, row, start);
  let min: Bound = songStart;
  if (below?.gap) min = { ms: below.at, at: below.at, why: "prevEnd" };
  else if (below) min = { ms: below.at + STEP_MS, at: below.at, why: "prevStart" };
  let max = songEnd;
  if (above != null) max = { ms: above - STEP_MS, at: above, why: "nextStart" };
  if (withEnd && end != null && end <= (above ?? end)) max = { ms: end - STEP_MS, at: end, why: "ownEnd" };
  // The word stamps move with the start: none may pass a bound, nor fall below 0.
  const marks = markSpan(model, row, start, held);
  if (marks && marks.first < start) min = { ...min, ms: min.ms + (start - marks.first) };
  if (marks && marks.last > start) max = { ...max, ms: max.ms - (marks.last - start) };
  return { min, max };
}

/**
 * Where a row's first stamp may go. An unstamped row may go anywhere in the song. A gap that ends a line
 * moves as that line's end, so it takes the end's bounds.
 */
export function startBounds(model: DraftModel, row: number, durationMs: number, held: readonly number[] = []): Bounds {
  const owner = ownerOf(model, row);
  return (owner != null ? endBounds(model, owner, durationMs) : null) ?? startBoundsOf(model, row, durationMs, true, held);
}

/**
 * Where a row's end may go: after its start and its word stamps, before the next stamp or the song end.
 * Null for a row that cannot take an end (see `endRange`).
 */
export function endBounds(
  model: DraftModel,
  row: number,
  durationMs: number,
  held: readonly number[] = [],
): Bounds | null {
  const range = endRange(model, row);
  if (!range) return null;
  const marks = markSpan(model, row, range.from, held);
  const floor = Math.max(range.from, marks?.last ?? range.from);
  const min: Bound = { ms: floor + STEP_MS, at: range.from, why: "ownStart" };
  if (range.to != null) return { min, max: { ms: range.to - STEP_MS, at: range.to, why: "nextStart" } };
  const { end } = songOf(model, durationMs);
  return { min, max: { ms: end - STEP_MS, at: end, why: "songEnd" } };
}

// `ms` snapped and held within `bounds`, widened to take in `current` so a time already outside them only
// moves back toward them. Null when there is no current time and the bounds leave no room.
function hold(ms: number, { min, max }: Bounds, current: number | null): { ms: number; stop: Bound | null } | null {
  const lo = current == null ? min.ms : Math.min(min.ms, current);
  const hi = current == null ? max.ms : Math.max(max.ms, current);
  if (lo > hi) return null;
  const v = snap(ms);
  if (v < lo) return { ms: lo, stop: min };
  if (v > hi) return { ms: hi, stop: max };
  return { ms: v, stop: null };
}

const tuned = (before: DraftModel, after: DraftModel, stop: Bound | null): Tuned => ({
  model: after,
  stop,
  step: pushedStep(before, after),
});

function endTo(model: DraftModel, row: number, ms: number, opts: TuneOptions, caretRow: number): Tuned {
  const bounds = endBounds(model, row, opts.durationMs, opts.held);
  if (!bounds) return { model, stop: null, step: null };
  const held = hold(ms, bounds, endStampOf(model, row));
  if (!held) return { model, stop: bounds.max, step: null };
  return tuned(model, stampEnd(model, row, held.ms, caretRow, opts.merge ?? null), held.stop);
}

/**
 * Moves a row's start to `ms`, held between its bounds; its word stamps move with it. A gap that ends a
 * line moves as that line's end.
 */
export function tuneStart(model: DraftModel, row: number, ms: number, opts: TuneOptions): Tuned {
  if (row < 0 || row >= lyricRows(model).length) return { model, stop: null, step: null };
  const owner = ownerOf(model, row);
  if (owner != null) return endTo(model, owner, ms, opts, row);
  const held = hold(ms, startBoundsOf(model, row, opts.durationMs, true, opts.held), startOf(model, row));
  if (!held) return { model, stop: null, step: null };
  return tuned(model, stampRow(model, row, held.ms, row, opts.merge ?? null), held.stop);
}

/** Moves a row's end to `ms`, or adds one there, held between its bounds. A row with no end range stays. */
export function tuneEnd(model: DraftModel, row: number, ms: number, opts: TuneOptions): Tuned {
  return endTo(model, row, ms, opts, row);
}

/**
 * A start typed into the field: as `tuneStart`, except that a start at or past the row's own end drops
 * the end first, in the same step, so the start and its word stamps are then held by the next stamp.
 */
export function typeStart(
  model: DraftModel,
  row: number,
  ms: number,
  { durationMs, held }: { durationMs: number; held?: readonly number[] },
): Tuned & { endDropped: boolean } {
  const endMs = endStampOf(model, row);
  if (endMs == null || snap(ms) < endMs) return { ...tuneStart(model, row, ms, { durationMs, held }), endDropped: false };
  const cleared = clearEnd(model, row);
  const moved = tuneStart(cleared, row, ms, { durationMs, merge: pushedStep(model, cleared), held });
  return { model: moved.model, stop: moved.stop, step: pushedStep(model, moved.model), endDropped: true };
}

/**
 * Where Add end puts a row's end: a little after its start, short of the next stamp, within its bounds.
 * Null when the row cannot take an end or has no room for one.
 */
export function defaultEnd(model: DraftModel, row: number, durationMs: number): number | null {
  const bounds = endBounds(model, row, durationMs);
  const start = startOf(model, row);
  if (!bounds || start == null || bounds.min.ms > bounds.max.ms) return null;
  const want = snap(Math.max(start + STEP_MS, Math.min(start + ADD_END_MS, bounds.max.at - ADD_END_ROOM_MS)));
  return Math.min(bounds.max.ms, Math.max(bounds.min.ms, want));
}

/**
 * The step a nudge of control `key` on `row` at `nowMs` folds into: the burst's own, when it is the same
 * control on the same row within the burst window and no other edit came since. Null starts a new burst,
 * whose step is the one the nudge pushes.
 */
export function burstStep(
  last: Burst | null,
  key: string,
  row: number,
  nowMs: number,
  model: DraftModel,
): UndoStep | null {
  if (!last || last.key !== key || last.row !== row || nowMs - last.at >= BURST_MS) return null;
  return model.past[model.past.length - 1] === last.step ? last.step : null;
}

/** What the tuner draws for a row. An unstamped row has no span and no neighbours. */
export function lineSpan(model: DraftModel, row: number, durationMs: number): LineSpan {
  const start = startOf(model, row);
  if (start == null) return { startMs: null, endMs: null, openRun: false, prev: null, nextMs: null };
  const { below, above, end } = around(model, row, start);
  const prev = below ? { at: below.at, why: below.gap ? ("prevEnd" as const) : ("prevStart" as const) } : null;
  if (end != null) return { startMs: start, endMs: end, openRun: false, prev, nextMs: above };
  return { startMs: start, endMs: above ?? songOf(model, durationMs).end, openRun: true, prev, nextMs: above };
}
