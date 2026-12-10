/*
 * The small math and drawing helpers the Gear Train shares across its modules: easing, rect padding, union and
 * distance, a seeded stream, the metals, the blued screw, the rounded plate outline and the star glint. In CSS
 * pixels.
 */

// -- Type Imports --
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Rgb = [number, number, number];
export type Ctx2D = OffscreenCanvasRenderingContext2D;

export const TAU = Math.PI * 2;

export const clampTo = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const easeBy = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const smoothstep = (v: number) => v * v * (3 - 2 * v);

export const rgba = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;

/** The distance from a point to a rect: 0 inside it. */
export const distToRect = (x: number, y: number, r: VisRect) =>
  Math.hypot(Math.max(r[0] - x, 0, x - r[0] - r[2]), Math.max(r[1] - y, 0, y - r[1] - r[3]));

/** The gap between two rects: 0 when they touch or overlap. */
export const rectGap = (a: VisRect, b: VisRect) =>
  Math.hypot(Math.max(0, b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2])), Math.max(0, b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3])));

/** A rect grown by mx across and my down, on each side. */
export const grow = (r: VisRect, mx: number, my = mx): VisRect => [r[0] - mx, r[1] - my, r[2] + 2 * mx, r[3] + 2 * my];

/** The smallest rect holding every rect given. */
export function union(rs: VisRect[]): VisRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rs) {
    x0 = Math.min(x0, r[0]);
    y0 = Math.min(y0, r[1]);
    x1 = Math.max(x1, r[0] + r[2]);
    y1 = Math.max(y1, r[1] + r[3]);
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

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

export type MetalName = "brass" | "bronze" | "steel" | "copper";

/** Four tones per metal: highlight, body, shade and the edge line. */
export const METALS: Record<MetalName, { hi: string; mid: string; lo: string; edge: string }> = {
  brass: { hi: "#f4d992", mid: "#c2913e", lo: "#7a5421", edge: "#34230d" },
  bronze: { hi: "#d2ab70", mid: "#916833", lo: "#523718", edge: "#24170a" },
  steel: { hi: "#dfe5eb", mid: "#8e99a6", lo: "#48505b", edge: "#1e2329" },
  copper: { hi: "#efb893", mid: "#b3714c", lo: "#613826", edge: "#2b180f" },
};

export function disc(c: Ctx2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
}

/** A blued screw of radius r on the origin, its slot at angle `slot`. */
export function screw(c: Ctx2D, r: number, slot: number) {
  const g = c.createRadialGradient(-r * 0.35, -r * 0.35, 0, 0, 0, r);
  g.addColorStop(0, "#6f9be8");
  g.addColorStop(0.5, "#2a4c9c");
  g.addColorStop(1, "#101f48");
  disc(c, 0, 0, r);
  c.fillStyle = g;
  c.fill();
  c.lineWidth = 0.6;
  c.strokeStyle = "#070d20";
  c.stroke();
  c.lineWidth = Math.max(0.7, r * 0.28);
  c.strokeStyle = "rgba(4, 8, 22, 0.9)";
  c.beginPath();
  c.moveTo(Math.cos(slot) * r * 0.85, Math.sin(slot) * r * 0.85);
  c.lineTo(-Math.cos(slot) * r * 0.85, -Math.sin(slot) * r * 0.85);
  c.stroke();
}

/** A blued screw at (x, y). */
export function screwAt(c: Ctx2D, x: number, y: number, r: number, slot: number) {
  c.save();
  c.translate(x, y);
  screw(c, r, slot);
  c.restore();
}

export function roundRect(c: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** A four-point star of light; the caller sets the composite. */
export function starGlint(c: Ctx2D, x: number, y: number, a: number, size: number) {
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
  c.lineWidth = 0.8;
  const d = size * 0.45;
  c.beginPath();
  c.moveTo(x - d, y - d);
  c.lineTo(x + d, y + d);
  c.moveTo(x - d, y + d);
  c.lineTo(x + d, y - d);
  c.stroke();
  c.fillStyle = "rgba(255, 250, 235, 1)";
  disc(c, x, y, 1.6);
  c.fill();
}
