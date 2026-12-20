/*
 * The wake rules for the running gallery, pure. A key, a click or a wheel turn wakes at once; a pointer
 * wakes only after it travels past a few pixels from where it rested, so the jitter of a still hand and
 * the pointer events a window change fires do not end the gallery.
 */

export interface Point {
  x: number;
  y: number;
}

/** Pixels the pointer must travel from its resting point to wake the gallery. */
export const WAKE_MOVE_PX = 6;

/** Right after the gallery appears, pointer events are spurious and only reset the resting point. */
export const WAKE_GRACE_MS = 500;

/** Whether the pointer at `now` has left its resting point by more than the threshold. */
export function pointerWakes(origin: Point | null, now: Point, px: number = WAKE_MOVE_PX): boolean {
  if (origin == null) return false;
  return Math.hypot(now.x - origin.x, now.y - origin.y) > px;
}

/** Whether the grace window after the gallery appeared is still open. */
export function inGrace(shownAt: number, now: number): boolean {
  return now - shownAt < WAKE_GRACE_MS;
}
