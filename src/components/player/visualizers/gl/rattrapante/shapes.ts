/*
 * The small math and drawing helpers the Rattrapante shares across its modules: clock angles, easing, rect
 * padding and distance, a seeded stream, the metals and the star glint. In CSS pixels.
 *
 * Clock angles run from 0 at twelve, clockwise: `dir` is the unit vector, `arcA` the matching canvas arc angle.
 */

// -- Type Imports --
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Rgb = [number, number, number];
export type Ctx2D = OffscreenCanvasRenderingContext2D;

export const TAU = Math.PI * 2;

export const clampTo = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const easeBy = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const dir = (a: number): [number, number] => [Math.sin(a), -Math.cos(a)];

export const arcA = (a: number) => a - Math.PI / 2;

export const rgba = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;

/** The distance from a point to a rect: 0 inside it. */
export const distToRect = (x: number, y: number, r: VisRect) =>
  Math.hypot(Math.max(r[0] - x, 0, x - r[0] - r[2]), Math.max(r[1] - y, 0, y - r[1] - r[3]));

/** A rect grown by m on every side. */
export const grow = (r: VisRect, m: number): VisRect => [r[0] - m, r[1] - m, r[2] + 2 * m, r[3] + 2 * m];

/** A seeded stream in [0, 1). */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Four tones per metal, from the deepest shade to the highlight. */
export const METAL = {
  gold: ["#3d2608", "#8a5d1c", "#d6a64a", "#fff0b8"],
  steel: ["#1e2329", "#48505b", "#8e99a6", "#e7ecf1"],
  blued: ["#070d20", "#101f48", "#2a4c9c", "#7fa6f0"],
  // Blued steel catching the light, for the black dial.
  bluedLit: ["#0c1c4a", "#2450b8", "#5f93f5", "#dbe8ff"],
  red: ["#3a0b08", "#8c1f17", "#d9432f", "#ffb2a2"],
} as const;

export type Metal = keyof typeof METAL;

export function circle(c: Ctx2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
}

/** A four-point star of light, added over what is there. */
export function glint(c: Ctx2D, x: number, y: number, a: number, size: number) {
  if (a < 0.02) return;
  c.save();
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = Math.min(1, a);
  c.strokeStyle = "rgba(255, 244, 220, 1)";
  c.lineCap = "round";
  c.lineWidth = 1.3;
  c.beginPath();
  c.moveTo(x - size, y);
  c.lineTo(x + size, y);
  c.moveTo(x, y - size);
  c.lineTo(x, y + size);
  c.stroke();
  const d = size * 0.4;
  c.lineWidth = 0.8;
  c.beginPath();
  c.moveTo(x - d, y - d);
  c.lineTo(x + d, y + d);
  c.moveTo(x - d, y + d);
  c.lineTo(x + d, y - d);
  c.stroke();
  circle(c, x, y, 1.7);
  c.fillStyle = "rgba(255, 250, 235, 1)";
  c.fill();
  c.restore();
}
