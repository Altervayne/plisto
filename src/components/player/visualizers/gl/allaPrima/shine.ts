/*
 * The shine of wet paint: the lit ridge of each fresh stroke catches the light, then dulls as it sets.
 */

// -- Type Imports --
import type { Wet } from "./painter";
import type { Ctx2D } from "../shared/paint";

// Seconds a ridge takes to set.
const SET_SECS = 0.9;

/** Ages each wet stroke by `dt` and draws the ridges still shining. */
export function drawShine(c: Ctx2D, wet: readonly Wet[], dt: number) {
  c.lineCap = "round";
  c.lineWidth = 1.6;
  for (const m of wet) {
    m.age += dt;
    const a = 0.55 * Math.pow(Math.max(0, 1 - m.age / SET_SECS), 2);
    if (a < 0.02) continue;
    c.strokeStyle = `rgba(255, 252, 240, ${a})`;
    c.beginPath();
    c.moveTo(m.x - m.dx * m.L * 0.36 + m.nx * m.w * 0.36, m.y - m.dy * m.L * 0.36 + m.ny * m.w * 0.36);
    c.lineTo(m.x + m.dx * m.L * 0.2 + m.nx * m.w * 0.36, m.y + m.dy * m.L * 0.2 + m.ny * m.w * 0.36);
    c.stroke();
  }
}
