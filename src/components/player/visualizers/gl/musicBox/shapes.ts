/*
 * The small math and drawing helpers the Music Box shares across its modules: easing, rect distance and padding, a
 * seeded stream, and the blued or brass screw, the ruby jewel and the brass star wheel. In CSS pixels.
 */

// -- Type Imports --
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Rgb = readonly [number, number, number];
export type Ctx2D = OffscreenCanvasRenderingContext2D;

export const TAU = Math.PI * 2;
// The lamp's direction over the box, upper left.
export const LIGHT = -2.3;

export const clampTo = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const easeBy = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const rgb = (c: Rgb, a = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;

/** The distance from a point to a rect: 0 inside it. */
export const distToRect = (x: number, y: number, r: VisRect) =>
  Math.hypot(Math.max(r[0] - x, 0, x - r[0] - r[2]), Math.max(r[1] - y, 0, y - r[1] - r[3]));

/** The gap between two rects: 0 when they touch or overlap. */
export const rectGap = (a: VisRect, b: VisRect) =>
  Math.hypot(Math.max(0, b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2])), Math.max(0, b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3])));

/** A rect grown by m on every side. */
export const grow = (r: VisRect, m: number): VisRect => [r[0] - m, r[1] - m, r[2] + 2 * m, r[3] + 2 * m];

/** A seeded linear congruential stream in [0, 1). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A screw with a drop shadow, its slot at angle `ang`: blued steel or brass. */
export function screw(c: Ctx2D, x: number, y: number, r: number, ang: number, blued: boolean) {
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  if (blued) {
    g.addColorStop(0, "#8fb0f4");
    g.addColorStop(0.45, "#2d4fb0");
    g.addColorStop(1, "#0c1646");
  } else {
    g.addColorStop(0, "#f6e0a0");
    g.addColorStop(1, "#7a5a22");
  }
  c.fillStyle = "rgba(0, 0, 0, 0.4)";
  c.beginPath();
  c.arc(x + 1, y + 1.6, r * 1.08, 0, TAU);
  c.fill();
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.strokeStyle = "rgba(8, 10, 20, 0.85)";
  c.lineWidth = Math.max(1, r * 0.26);
  c.beginPath();
  c.moveTo(x - Math.cos(ang) * r * 0.8, y - Math.sin(ang) * r * 0.8);
  c.lineTo(x + Math.cos(ang) * r * 0.8, y + Math.sin(ang) * r * 0.8);
  c.stroke();
}

/** A ruby in a gold setting. */
export function jewel(c: Ctx2D, x: number, y: number, r: number) {
  c.fillStyle = "#c9a24a";
  c.beginPath();
  c.arc(x, y, r * 1.45, 0, TAU);
  c.fill();
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r);
  g.addColorStop(0, "#ff9fb0");
  g.addColorStop(0.35, "#d81b4a");
  g.addColorStop(1, "#4a0616");
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.fillStyle = "rgba(255, 255, 255, 0.85)";
  c.beginPath();
  c.arc(x - r * 0.35, y - r * 0.4, r * 0.18, 0, TAU);
  c.fill();
}

/** A brass star wheel of radius r turned to angle a, with its steel arbor. */
export function starWheel(c: Ctx2D, x: number, y: number, r: number, a: number) {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.beginPath();
  for (let i = 0; i < 12; i++) {
    const q = i % 2 ? r * 0.45 : r;
    c.lineTo(Math.cos((i * TAU) / 12) * q, Math.sin((i * TAU) / 12) * q);
  }
  c.closePath();
  const g = c.createLinearGradient(-r, -r, r, r);
  g.addColorStop(0, "#f8e2a2");
  g.addColorStop(0.5, "#c49445");
  g.addColorStop(1, "#6e4c18");
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = "rgba(40, 24, 4, 0.7)";
  c.lineWidth = 0.8;
  c.stroke();
  c.fillStyle = "#e8edf2";
  c.beginPath();
  c.arc(0, 0, r * 0.2, 0, TAU);
  c.fill();
  c.restore();
}
