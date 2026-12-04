/*
 * Dragging a word boundary on the tuner strip, pure over the draft model, in file time. A boundary here is
 * a unit's start from the second unit on: the line's own start and end belong to the line handles. It
 * moves as Alt+Left and Alt+Right move it, through `setBoundary`, held between the timed units around it
 * with one step of room, and never leaves its line: it stays a step clear of the line's stamp and of the
 * next stamp. Its own pause end, written or pending, and a pending end of the word before hold it as they
 * hold the keys. A unit with a seed drags too, and takes the stamp as the keys would give it. A drag is
 * one undo step: its first edit pushes the step and each later edit folds into it while it is still the
 * last one; a drag that ends where it began drops that step (`dropStep`).
 */

// -- Utils Imports --
import { pushedStep } from "../../lib/lyrics/draftModel";
import { WORD_MIN_MS, boundaryAt, lineEndMs, pauseHold, setBoundary } from "./wordTiming";

// -- Type Imports --
import type { DraftModel, UndoStep } from "../../lib/lyrics/draftModel";
import type { WordUnit } from "../../lib/lyrics/wordMarks";
import type { Bound, Bounds } from "./lineTune";
import type { PendingEnd, WordRow } from "./wordTiming";

/** A boundary the strip can drag: unit `b`'s start, where it stands now, and how far it may go. */
export interface WordGrip extends Bounds {
  b: number;
  ms: number;
}

/** The result of one drag move: the draft, the bound the move was held at, and the step it pushed. */
export interface WordDragged {
  model: DraftModel;
  stop: Bound | null;
  step: UndoStep | null;
}

const snap = (ms: number) => Math.round(ms / WORD_MIN_MS) * WORD_MIN_MS;

/**
 * The range unit `b`'s start may be dragged in, both bounds included, with what sets each. Null for the
 * first unit, a unit with neither a stamp nor a seed, or a boundary squeezed out of its line.
 */
export function boundaryRange(
  row: WordRow,
  units: readonly WordUnit[],
  seeds: readonly (number | null)[],
  b: number,
  pending: PendingEnd | null = null,
): Bounds | null {
  const n = units.length;
  if (b < 1 || b >= n) return null;
  const at = (k: number) => boundaryAt(row, units, seeds, k);
  if (at(b) == null) return null;

  let min: Bound = { ms: row.startMs + WORD_MIN_MS, at: row.startMs, why: "ownStart" };
  for (let k = b - 1; k >= 0; k--) {
    const s = at(k);
    if (s == null) continue;
    const end = units[k].endMs;
    const prev: Bound =
      end != null ? { ms: end, at: end, why: "prevWordEnd" } : { ms: s + WORD_MIN_MS, at: s, why: "prevWordStart" };
    if (prev.ms > min.ms) min = prev;
    break;
  }

  const lineEnd = lineEndMs(row, units);
  const closed = units[n - 1].endMs != null || row.nextMs == null;
  let max: Bound = { ms: lineEnd - WORD_MIN_MS, at: lineEnd, why: closed ? "ownEnd" : "nextStart" };
  for (let k = b + 1; k < n; k++) {
    const s = at(k);
    if (s == null) continue;
    max = { ms: s - WORD_MIN_MS, at: s, why: "nextWord" };
    break;
  }
  if (row.nextMs != null && row.nextMs - WORD_MIN_MS < max.ms) {
    max = { ms: row.nextMs - WORD_MIN_MS, at: row.nextMs, why: "nextStart" };
  }
  const pause = pauseHold(units, b, pending);
  if (pause.lo != null && pause.lo > min.ms) min = { ms: pause.lo, at: pause.lo, why: "prevWordEnd" };
  if (pause.hi != null && pause.hi - WORD_MIN_MS < max.ms) {
    max = { ms: pause.hi - WORD_MIN_MS, at: pause.hi, why: "ownWordEnd" };
  }
  return min.ms <= max.ms ? { min, max } : null;
}

/** Every boundary of the open line the strip can drag, in unit order. */
export function wordGrips(
  row: WordRow,
  units: readonly WordUnit[],
  seeds: readonly (number | null)[],
  pending: PendingEnd | null = null,
): WordGrip[] {
  const out: WordGrip[] = [];
  for (let b = 1; b < units.length; b++) {
    const range = boundaryRange(row, units, seeds, b, pending);
    const ms = boundaryAt(row, units, seeds, b);
    if (range && ms != null) out.push({ b, ms, ...range });
  }
  return out;
}

/** Moves unit `b`'s start toward `ms`, snapped to the file's step and held inside `boundaryRange`. */
export function dragBoundary(
  model: DraftModel,
  row: WordRow,
  units: readonly WordUnit[],
  seeds: readonly (number | null)[],
  b: number,
  ms: number,
  merge: UndoStep | null = null,
  pending: PendingEnd | null = null,
): WordDragged {
  const range = boundaryRange(row, units, seeds, b, pending);
  if (!range) return { model, stop: null, step: null };
  const v = snap(ms);
  const stop = v < range.min.ms ? range.min : v > range.max.ms ? range.max : null;
  const next = setBoundary(model, row, units, seeds, b, stop ? stop.ms : v, merge, pending).model;
  return { model: next, stop, step: pushedStep(model, next) };
}
