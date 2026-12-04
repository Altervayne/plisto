/*
 * The seek bar's hold: after a seek the bar keeps showing the target until the reported position lands
 * near it, so the thumb does not fall back to the stale position between release and the engine's report.
 * Pure: the caller passes the clock.
 */

/** A seek target the bar is holding, and when the hold began (ms on the caller's clock). */
export interface SeekHold {
  secs: number;
  since: number;
}

/** A reported position within this many seconds of the target is the seek landing (playback moves on a little). */
export const HOLD_TOLERANCE_S = 1;

/** A hold older than this lets go, so a failed or swallowed seek gives the bar back the real position. */
export const HOLD_TIMEOUT_MS = 2000;

/** The position to show, and the hold that remains: null once the report lands or the hold times out. */
export function shownPosition(
  hold: SeekHold | null,
  position: number,
  now: number,
): { value: number; hold: SeekHold | null } {
  if (!hold) return { value: position, hold: null };
  if (Math.abs(position - hold.secs) <= HOLD_TOLERANCE_S || now - hold.since >= HOLD_TIMEOUT_MS) {
    return { value: position, hold: null };
  }
  return { value: hold.secs, hold };
}
