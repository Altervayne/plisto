/*
 * The small math and drawing helpers the Orrery shares across its modules: easing, rect padding and distance, a
 * seeded stream, and the blued screw and the star glint every casting and the comet use. In CSS pixels.
 */

// -- Type Imports --
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Rgb = [number, number, number];
export type Ctx2D = OffscreenCanvasRenderingContext2D;

export const TAU = Math.PI * 2;

export const clampTo = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const easeBy = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const mixRgb = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export const rgba = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;

/** The distance from a point to a rect: 0 inside it. */
export const distToRect = (x: number, y: number, r: VisRect) =>
  Math.hypot(Math.max(r[0] - x, 0, x - r[0] - r[2]), Math.max(r[1] - y, 0, y - r[1] - r[3]));

/** A rect grown by mx across and my down, on each side. */
export const grow = (r: VisRect, mx: number, my = mx): VisRect => [r[0] - mx, r[1] - my, r[2] + 2 * mx, r[3] + 2 * my];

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

export function circle(c: Ctx2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
}

/** A blued screw head with its slot at angle `slot`. */
export function screw(c: Ctx2D, x: number, y: number, r: number, slot: number) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
  g.addColorStop(0, "#7fa6f0");
  g.addColorStop(0.5, "#2a4c9c");
  g.addColorStop(1, "#101f48");
  circle(c, x, y, r);
  c.fillStyle = g;
  c.fill();
  c.lineWidth = 0.6;
  c.strokeStyle = "#070d20";
  c.stroke();
  c.lineWidth = Math.max(0.7, r * 0.28);
  c.strokeStyle = "rgba(4, 8, 22, 0.85)";
  const dx = Math.cos(slot) * r * 0.85;
  const dy = Math.sin(slot) * r * 0.85;
  c.beginPath();
  c.moveTo(x - dx, y - dy);
  c.lineTo(x + dx, y + dy);
  c.stroke();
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
  circle(c, x, y, 1.7);
  c.fillStyle = "rgba(255, 250, 235, 1)";
  c.fill();
  c.restore();
}
