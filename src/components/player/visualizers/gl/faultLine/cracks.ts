/*
 * The cracks a strong beat runs across a panel. Each rides on its panel, draws itself in over a fraction of a second
 * and fades out at the end of its life; at night the backlight shows through it.
 */

// -- Local Imports --
import { clamp, rgb } from "../shared/concrete";

// -- Type Imports --
import type { Ctx2D } from "../shared/concrete";
import type { Panel } from "./panels";

// Seconds a crack stays, the last four of them fading.
export const CRACK_LIFE = 16;

// The most cracks the wall holds at once.
export const MAX_CRACKS = 12;

/** Runs a crack from the panel's top edge down across it. */
export function crack(p: Panel, rr: () => number) {
  const [, , w, h] = p.q;
  const pts: [number, number][] = [[rr() * w, 0]];
  let a = Math.PI / 2 + (rr() - 0.5);
  while (pts[pts.length - 1][1] < h && pts.length < 14) {
    a = clamp(a + (rr() - 0.5) * 1.2, 0.5, 2.6);
    const q = pts[pts.length - 1];
    const l = 6 + rr() * 12;
    pts.push([clamp(q[0] + Math.cos(a) * l, 2, w - 2), Math.min(h, q[1] + Math.sin(a) * l)]);
  }
  p.cracks.push({ pts, age: 0 });
}

/** Ages and draws a panel's cracks at (x, y); `col` is the backlight at night. Returns how many ran out. */
export function drawCracks(c: Ctx2D, p: Panel, x: number, y: number, dt: number, light: boolean, col: readonly number[]): number {
  c.lineWidth = 1.5;
  for (const k of p.cracks) {
    k.age += dt;
    const a = Math.min(1, (CRACK_LIFE - k.age) / 4);
    const n = Math.min(k.pts.length, 2 + Math.floor(k.age * 50));
    c.strokeStyle = light ? `rgba(20,22,34,${0.8 * a})` : rgb(col, 0.9 * a);
    c.beginPath();
    k.pts.slice(0, n).forEach((q, i) => (i ? c.lineTo(x + q[0], y + q[1]) : c.moveTo(x + q[0], y + q[1])));
    c.stroke();
  }
  const before = p.cracks.length;
  p.cracks = p.cracks.filter((k) => k.age < CRACK_LIFE);
  return before - p.cracks.length;
}
