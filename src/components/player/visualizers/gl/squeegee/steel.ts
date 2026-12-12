/*
 * The blades of Squeegee in flight: a steel edge with the paint it is pushing piled in front of it.
 */

// -- Local Imports --
import { tiltTo } from "./blade";
import { css, mix } from "../shared/paint";

// -- Type Imports --
import type { Pull } from "./blade";
import type { Ctx2D } from "../shared/paint";

/** Draws the blade of every pull still on the canvas, held at its tilt. */
export function drawSteel(c: Ctx2D, pulls: readonly Pull[], W: number, H: number) {
  for (const p of pulls) {
    c.save();
    tiltTo(c, p, W, H);
    const bar = (m0: number, m1: number, style: string) => {
      c.fillStyle = style;
      if (p.across) c.fillRect(m0, p.cross0 - 6, m1, p.len + 12);
      else c.fillRect(p.cross0 - 6, m0, p.len + 12, m1);
    };
    const back = p.dir > 0 ? -12 : 4;
    bar(p.x + (p.dir > 0 ? 0 : -7), 7, css(mix(p.A, p.B, 0.5)));
    bar(p.x + back + 3, 9, "rgba(0, 0, 0, 0.25)");
    bar(p.x + back, 8, "#b9c0ca");
    bar(p.x + back, 2, "#f3f5f8");
    c.restore();
  }
}
