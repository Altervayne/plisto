/*
 * The hand-off from the Spin box to the Player, as pure math: the timings, the easings, and where the
 * flying cover sits at each moment. The clone moves by its box, not by scale, so its corner radius stays
 * the cover's own the whole way.
 */

// -- Unit Imports --
import { easeInOutCubic } from "./spinMotion";

// -- Tunables: every timing of the hand-off --
export const FLIGHT = {
  paneOutMs: 170, // Home fades out around the lifted cover
  flyMs: 520, // the cover travels to the Player's
  paneInMs: 380, // the Player fades in around it, from the start of the travel
  landMs: 140, // the clone hands over to the Player's own cover
  findMs: 900, // the wait for the Player's cover; past it the clone fades where it is
  fadeOutMs: 140, // reduced motion: Home out
  fadeInMs: 200, // reduced motion: the Player in
  exitEase: "cubic-bezier(0.4, 0, 1, 1)",
  enterEase: "cubic-bezier(0.2, 0.7, 0.3, 1)",
};

/** A box on screen, in px. */
export interface FlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether a box has any size: a hidden or unlaid element measures empty. */
export function measurable(rect: FlightRect): boolean {
  return rect.w > 0 && rect.h > 0;
}

/** The clone's box at travel `t` (0 to 1) from `from` to `to`, eased in and out. */
export function flightRect(from: FlightRect, to: FlightRect, t: number): FlightRect {
  const e = easeInOutCubic(Math.min(1, Math.max(0, t)));
  return {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e,
    w: from.w + (to.w - from.w) * e,
    h: from.h + (to.h - from.h) * e,
  };
}

/** How Play leaves for the Player: the cover flies, or with reduced motion or no cover on show the pane crossfades. */
export function leavePlan(reduced: boolean, coverShown: boolean): "fly" | "fade" {
  return !reduced && coverShown ? "fly" : "fade";
}
