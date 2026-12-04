/*
 * Left and Right in the Lines pass step the play head by a fixed amount. The main player reports its
 * position only on a status tick, so a held key steps from the last requested target while the report has
 * not caught up, and the steps compound. Pure: the caller passes the clock.
 */

// -- Utils Imports --
import { shownPosition } from "../../player/seekHold";
import type { SeekHold } from "../../player/seekHold";

/**
 * The target of a step of `deltaMs` from the play head, and the hold that carries to the next step. The
 * target never goes below 0, nor above `maxMs` when that is known (above 0).
 */
export function stepTarget(
  hold: SeekHold | null,
  positionMs: number,
  deltaMs: number,
  maxMs: number,
  now: number,
): { targetMs: number; hold: SeekHold } {
  const from = shownPosition(hold, positionMs / 1000, now).value * 1000;
  let targetMs = Math.max(0, from + deltaMs);
  if (maxMs > 0) targetMs = Math.min(maxMs, targetMs);
  return { targetMs, hold: { secs: targetMs / 1000, since: now } };
}
