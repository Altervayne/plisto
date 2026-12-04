/*
 * Word times the Words pass holds outside the file, seeds and a pending end, kept as offsets from their
 * line's start so they move with it as the line's word stamps do. Read back, they snap to the 10 ms the
 * file writes.
 */

// -- Type Imports --
import type { WordUnit } from "../../lib/lyrics/wordMarks";

/** The finest step the file writes. */
const STEP_MS = 10;

const snap = (ms: number) => Math.round(ms / STEP_MS) * STEP_MS;

/** A held time as an offset from the line's start. */
export function offsetFrom(ms: number, startMs: number): number {
  return ms - startMs;
}

/** A held offset read against the line's start as it is now. */
export function heldAt(offset: number, startMs: number): number {
  return snap(startMs + offset);
}

/** Each unit's seed in file time, null where it has a stamp or no seed. `offsets` is keyed by `unit.from`. */
export function seedsAt(
  units: readonly WordUnit[],
  offsets: ReadonlyMap<number, number>,
  startMs: number,
): (number | null)[] {
  return units.map((u) => {
    const offset = u.startMs == null ? offsets.get(u.from) : undefined;
    return offset == null ? null : heldAt(offset, startMs);
  });
}

/** Every held time, seeds and a pending end, as offsets from the line's start: what a start move carries. */
export function heldOffsets(seeds: readonly (number | null)[], pendingMs: number | null, startMs: number): number[] {
  const out = seeds.filter((s): s is number => s != null).map((s) => s - startMs);
  if (pendingMs != null) out.push(pendingMs - startMs);
  return out;
}
