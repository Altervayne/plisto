/*
 * The Words pass of Timing mode, pure over the draft model. It lists the timed lines with text; the open
 * line loops from a second before its stamp to where it ends, and each of its units takes a stamp. Times
 * here are file times, the play head plus the draft's offset, as line stamps are. A stamp must land after
 * the unit before and before the unit after, or it is refused. A line ends at the next line's stamp
 * unless its last unit carries an end, which never runs past that stamp. Every edit sets one mark on the
 * line and goes through the draft model as one undo step, marking the line edited.
 */

// -- Utils Imports --
import { rowLines, setRowWords } from "../../lib/lyrics/draftModel";
import { unitsOf, withEnd, withStart } from "../../lib/lyrics/wordMarks";
import { LAST_LINE_MS } from "../player/karaokeSweep";
import { fileStamp, timingRows } from "./timing";

// -- Type Imports --
import type { DraftModel, UndoStep } from "../../lib/lyrics/draftModel";
import type { WordUnit } from "../../lib/lyrics/wordMarks";
import type { LyricsLine } from "../../types";

/** How long before its stamp a line's loop starts, so a first word sung on the stamp can be caught. */
export const PREROLL_MS = 1000;

/** How far Alt+Left and Alt+Right move a word boundary, and with Shift. */
export const WORD_NUDGE_MS = 50;
export const WORD_FINE_MS = 10;

/** The shortest a unit can be between two stamps: the hundredth the file writes, so two never merge. */
export const WORD_MIN_MS = 10;

/** One line of the Words pass: its draft row, the line, its stamp, and the next stamp in the song. */
export interface WordRow {
  row: number;
  line: LyricsLine;
  startMs: number;
  nextMs: number | null;
  breakBefore: boolean;
}

/** The lines the Words pass lists: timed lines with text. A blank line or a gap has no words. */
export function wordRows(model: DraftModel): WordRow[] {
  const stamps = rowLines(model)
    .flatMap((l) => l.stamps)
    .sort((a, b) => a - b);
  const out: WordRow[] = [];
  let pendingBreak = false;
  for (const r of timingRows(model)) {
    if (r.breakBefore) pendingBreak = out.length > 0;
    if (r.line.text.trim() === "" || r.line.stamps.length === 0) continue;
    const startMs = r.line.stamps[0];
    out.push({
      row: r.row,
      line: r.line,
      startMs,
      nextMs: stamps.find((ms) => ms > startMs) ?? null,
      breakBefore: pendingBreak,
    });
    pendingBreak = false;
  }
  return out;
}

/** Where a line's sweep ends: its last unit's end, else the next line's stamp. */
export function lineEndMs(row: WordRow, units: readonly WordUnit[]): number {
  const closing = units[units.length - 1]?.endMs;
  if (closing != null) return closing;
  return row.nextMs ?? row.startMs + LAST_LINE_MS;
}

/** The span a line loops over, in file time: from the pre-roll to where the line ends. */
export function loopOf(row: WordRow, units: readonly WordUnit[]): { fromMs: number; toMs: number } {
  return { fromMs: Math.max(0, row.startMs - PREROLL_MS), toMs: lineEndMs(row, units) };
}

/** Which units count as stamped: a stamp the user stepped back over waits to be replaced. */
function liveStart(units: readonly WordUnit[], j: number, stale: ReadonlySet<number>): number | null {
  return stale.has(j) ? null : units[j].startMs;
}

/** Whether a stamp at `ms` keeps unit `j` after the stamped unit before it and before the one after. */
export function fits(
  row: WordRow,
  units: readonly WordUnit[],
  j: number,
  ms: number,
  stale: ReadonlySet<number> = new Set(),
): boolean {
  if (ms < loopOf(row, units).fromMs) return false;
  for (let k = j - 1; k >= 0; k--) {
    const s = liveStart(units, k, stale);
    if (s == null) continue;
    if (ms < (units[k].endMs ?? s + WORD_MIN_MS)) return false;
    break;
  }
  for (let k = j + 1; k < units.length; k++) {
    const s = liveStart(units, k, stale);
    if (s == null) continue;
    if (ms > s - WORD_MIN_MS) return false;
    break;
  }
  return true;
}

// The unit at `from` starts at `ms`, or loses its stamp; one undo step, or folded into `merge`.
function setStart(
  model: DraftModel,
  row: WordRow,
  from: number,
  ms: number | null,
  merge: UndoStep | null = null,
): DraftModel {
  return setRowWords(model, row.row, withStart(row.line, from, ms), merge);
}

// The unit ending at `to` ends at `ms`, or loses its end; null when the end cannot be written there.
function setEnd(model: DraftModel, row: WordRow, to: number, ms: number | null): DraftModel | null {
  const words = withEnd(row.line, to, ms);
  return words ? setRowWords(model, row.row, words) : null;
}

/** Whether a word time lies within its line: from the line's stamp to just before the next stamp. */
export function inLine(row: WordRow, ms: number): boolean {
  return ms >= row.startMs && (row.nextMs == null || ms <= row.nextMs - WORD_MIN_MS);
}

/** An end waiting for the next word's stamp: the unit it ends and its file time. */
export interface PendingEnd {
  unit: number;
  ms: number;
}

/**
 * Why a pending end can no longer be written: it lies outside the line, or its word now starts less than
 * a step before it. Null while it still fits.
 */
export function pendingMisfit(
  row: WordRow,
  units: readonly WordUnit[],
  pending: PendingEnd,
): "outside" | "beforeStart" | null {
  if (!inLine(row, pending.ms)) return "outside";
  const start = units[pending.unit]?.startMs;
  return start != null && pending.ms < start + WORD_MIN_MS ? "beforeStart" : null;
}

/**
 * The pause ends that hold unit `b`'s start besides its neighbours' stamps: its own end, written or
 * pending, stays a step after it (`hi` is that end), and a pending end of the unit before stays at or
 * before it (`lo`).
 */
export function pauseHold(
  units: readonly WordUnit[],
  b: number,
  pending: PendingEnd | null,
): { lo: number | null; hi: number | null } {
  const ends = [units[b]?.endMs, pending?.unit === b ? pending.ms : null].filter((e): e is number => e != null);
  return {
    lo: pending?.unit === b - 1 ? pending.ms : null,
    hi: ends.length > 0 ? Math.min(...ends) : null,
  };
}

/**
 * Enter: stamps unit `j` at the play head. A pending end of the unit before it is written with it, in
 * the same undo step, when the stamp comes at or after that end and the end still fits (`pendingMisfit`);
 * any other is dropped. Null when the stamp is out of order.
 */
export function stampWord(
  model: DraftModel,
  row: WordRow,
  units: readonly WordUnit[],
  j: number,
  playMs: number,
  stale: ReadonlySet<number> = new Set(),
  pending: PendingEnd | null = null,
): DraftModel | null {
  const ms = fileStamp(playMs, model.offsetMs);
  if (j < 0 || j >= units.length || !fits(row, units, j, ms, stale)) return null;
  const u = units[j];
  let words = withStart(row.line, u.from, ms);
  if (pending && pending.unit === j - 1 && ms >= pending.ms && pendingMisfit(row, units, pending) == null) {
    words = withEnd({ ...row.line, words }, units[j - 1].to, pending.ms) ?? words;
  }
  // An end the new stamp passed no longer holds.
  if (u.endMs != null && u.endMs <= ms) {
    const cleared = withEnd({ ...row.line, words }, u.to, null);
    return setRowWords(model, row.row, cleared ?? words);
  }
  return setRowWords(model, row.row, words);
}

// An end at or past the next line's stamp is cut there, which is where the line ends anyway.
function cutAtNext(row: WordRow, ms: number): number | null {
  return row.nextMs != null && ms >= row.nextMs ? null : ms;
}

/**
 * Enter on "end of line": the line's closing stamp at the play head, after its last stamped unit. Null
 * when it would come before that unit.
 */
export function stampLineEnd(
  model: DraftModel,
  row: WordRow,
  units: readonly WordUnit[],
  playMs: number,
  stale: ReadonlySet<number> = new Set(),
): DraftModel | null {
  const ms = fileStamp(playMs, model.offsetMs);
  const lastLive = units.map((_, j) => liveStart(units, j, stale)).filter((s) => s != null).pop();
  if (units.length === 0 || lastLive == null || ms < lastLive + WORD_MIN_MS) return null;
  return setEnd(model, row, units[units.length - 1].to, cutAtNext(row, ms));
}

/**
 * Shift+Enter: the unit before `cur` ends at the play head, leaving a pause before the next. Null when
 * that unit has no stamp, the end comes too soon or after the next stamped unit, the next unit is joined
 * to it with no space to hold a pause, or the next unit has no stamp, so the end would start it instead.
 */
export function endWordBefore(
  model: DraftModel,
  row: WordRow,
  units: readonly WordUnit[],
  cur: number,
  playMs: number,
  stale: ReadonlySet<number> = new Set(),
): DraftModel | null {
  const j = cur - 1;
  const s = j >= 0 && j < units.length ? liveStart(units, j, stale) : null;
  if (s == null || units[cur]?.join) return null;
  const ms = fileStamp(playMs, model.offsetMs);
  if (ms < s + WORD_MIN_MS) return null;
  for (let k = cur; k < units.length; k++) {
    const next = liveStart(units, k, stale);
    if (next != null) {
      if (ms > next) return null;
      break;
    }
  }
  const end = j === units.length - 1 ? cutAtNext(row, ms) : ms;
  return setEnd(model, row, units[j].to, end);
}

/**
 * Shift+Enter before a word with no stamp yet: the end of the unit before `cur` at the play head, to be
 * written once that word is stamped. Null when the end could not stand: no stamp on the unit it ends, too
 * soon after its start, the last unit, or a next unit joined to it.
 */
export function pendingEndBefore(
  model: DraftModel,
  units: readonly WordUnit[],
  cur: number,
  playMs: number,
  stale: ReadonlySet<number> = new Set(),
): PendingEnd | null {
  const j = cur - 1;
  const s = j >= 0 && j < units.length - 1 ? liveStart(units, j, stale) : null;
  if (s == null || units[cur].join || units[cur].startMs != null) return null;
  const ms = fileStamp(playMs, model.offsetMs);
  return ms < s + WORD_MIN_MS ? null : { unit: j, ms };
}

/**
 * The seeds of a line with no word stamps: the interpolated sweep from its stamp to where it ends, spread
 * over the units by characters, rounded to the hundredth the file writes.
 */
export function seedsOf(row: WordRow, units: readonly WordUnit[]): number[] {
  const end = lineEndMs(row, units);
  const total = units.reduce((sum, u) => sum + u.text.length + 1, 0);
  let acc = 0;
  return units.map((u) => {
    const ms = row.startMs + ((end - row.startMs) * acc) / total;
    acc += u.text.length + 1;
    return Math.round(ms / 10) * 10;
  });
}

/** Ctrl+Enter: every unit with no stamp takes its seed. Null when a seed lies outside the line. */
export function keepSeeds(
  model: DraftModel,
  row: WordRow,
  units: readonly WordUnit[],
  seeds: readonly (number | null)[],
): DraftModel | null {
  if (units.some((u, j) => u.startMs == null && seeds[j] != null && !inLine(row, seeds[j] as number))) return null;
  let line = row.line;
  units.forEach((u, j) => {
    const seed = seeds[j];
    if (u.startMs == null && seed != null) line = { ...line, words: withStart(line, u.from, seed) };
  });
  return setRowWords(model, row.row, line.words);
}

/**
 * Where boundary `b` stands: unit `b`'s stamp or its seed, and past the last unit the line's end. Null
 * for a unit with neither.
 */
export function boundaryAt(
  row: WordRow,
  units: readonly WordUnit[],
  seeds: readonly (number | null)[],
  b: number,
): number | null {
  if (b >= units.length) return lineEndMs(row, units);
  return units[b].startMs ?? seeds[b] ?? null;
}

/**
 * Moves boundary `b` to `ms`, held between its neighbours: a unit's stamp after the one before and before
 * the one after, the line's end after its last stamp and no later than the next line. Returns the draft
 * and whether `ms` was reached without holding. A unit's stamp also stays a step before its own pause end
 * and at or after a `pending` end of the unit before (`pauseHold`). With `merge`, a unit's stamp folds
 * into that undo step.
 */
export function setBoundary(
  model: DraftModel,
  row: WordRow,
  units: readonly WordUnit[],
  seeds: readonly (number | null)[],
  b: number,
  ms: number,
  merge: UndoStep | null = null,
  pending: PendingEnd | null = null,
): { model: DraftModel; exact: boolean } {
  const n = units.length;
  const at = (k: number) => boundaryAt(row, units, seeds, k);
  const prev = (k: number) => {
    for (let i = k - 1; i >= 0; i--) {
      const s = at(i);
      if (s != null) return units[i].endMs ?? s + WORD_MIN_MS;
    }
    return null;
  };
  const { fromMs } = loopOf(row, units);
  if (b >= n) {
    const lo = prev(n) ?? fromMs;
    const hi = row.nextMs ?? Number.POSITIVE_INFINITY;
    const v = Math.max(lo, Math.min(hi, ms));
    const next = setEnd(model, row, units[n - 1].to, cutAtNext(row, v));
    return { model: next ?? model, exact: next != null && v === ms };
  }
  let lo = prev(b) ?? fromMs;
  let hi = lineEndMs(row, units) - WORD_MIN_MS;
  for (let k = b + 1; k < n; k++) {
    const s = at(k);
    if (s != null) {
      hi = s - WORD_MIN_MS;
      break;
    }
  }
  const pause = pauseHold(units, b, pending);
  if (pause.lo != null) lo = Math.max(lo, pause.lo);
  if (pause.hi != null) hi = Math.min(hi, pause.hi - WORD_MIN_MS);
  const v = Math.max(lo, Math.min(hi, ms));
  return { model: setStart(model, row, units[b].from, v, merge), exact: v === ms };
}

/**
 * Removes a split that carries a stamp: the part after it joins the part before, and its stamp goes.
 * The draft is unchanged when no stamp sits there.
 */
export function dropSplitStamp(model: DraftModel, row: WordRow, at: number): DraftModel {
  return setStart(model, row, at, null);
}

/** The words of edited lines that still have no stamp while others in the line do: their rows and counts. */
export function untimedWords(model: DraftModel): Array<{ row: number; count: number; first: number }> {
  const out: Array<{ row: number; count: number; first: number }> = [];
  rowLines(model).forEach((line, row) => {
    if (!line.edited || !line.words.some((w) => w.time_ms != null)) return;
    const units = unitsOf(line);
    const missing = units.map((u, j) => (u.startMs == null ? j : -1)).filter((j) => j >= 0);
    if (missing.length > 0) out.push({ row, count: missing.length, first: missing[0] });
  });
  return out;
}

/** Splits the editor holds for a row, against the text of the line they were made in. */
export type HeldSplits = ReadonlyMap<number, { text: string; at: readonly number[] }>;

/** The splits held for a row, while the row still holds the text they were made in; none otherwise. */
export function heldSplitsOf(held: HeldSplits, row: WordRow): readonly number[] {
  const entry = held.get(row.row);
  return entry && entry.text === row.line.text ? entry.at : [];
}
