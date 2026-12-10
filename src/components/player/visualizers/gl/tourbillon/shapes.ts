/*
 * The small math and drawing helpers the Tourbillon shares across its modules: easing, rect distance, a seeded
 * stream, the metal tones and their circular brushing, the gear and saw outlines, the ruby jewel, the blued screw
 * and the star of light a jewel or screw catches. In CSS pixels.
 */

// -- Type Imports --
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Ctx2D = OffscreenCanvasRenderingContext2D;
export type Vec = [number, number];
// Three tones of a metal: shade, body, highlight.
export type Tone = readonly [string, string, string];

export const TAU = Math.PI * 2;

export const GOLD: Tone = ["#6b4312", "#c9993f", "#fbe7a6"];
export const ROSE: Tone = ["#6a3320", "#c98660", "#f9d8bc"];
export const STEEL: Tone = ["#3a3f48", "#9aa1ad", "#f4f6fa"];
export const DARKSTEEL: Tone = ["#1c1f25", "#4a505b", "#9aa1ad"];
export const BLUED: Tone = ["#0e1a55", "#2c4fc4", "#a9c4ff"];

/** The plate's tones per theme, dark first. */
export interface PlateTheme {
  plate: Tone;
  stripe: Tone;
  bevel: Tone;
  floor: Tone;
  edge: number;
}

export const PLATE_THEMES: readonly [PlateTheme, PlateTheme] = [
  {
    plate: ["#15171b", "#23262c", "#3d414a"],
    stripe: ["#1c1f24", "#2b2e35", "#4d525d"],
    bevel: ["#3c4049", "#aab0bc", "#eef1f6"],
    floor: ["#06070a", "#0f1115", "#1d2026"],
    edge: 0.6,
  },
  {
    plate: ["#9ca2ab", "#c3c7ce", "#f3f4f6"],
    stripe: ["#a7adb5", "#cbcfd5", "#fafbfc"],
    bevel: ["#7c838e", "#d9dde3", "#ffffff"],
    floor: ["#24272d", "#363a41", "#50555f"],
    edge: 0.42,
  },
];

export const clampTo = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The share of the way an ease with time constant `tau` covers in `dt`. */
export const easeBy = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export const smoothTo1 = (v: number) => {
  const t = clampTo(v, 0, 1);
  return t * t * (3 - 2 * t);
};

export const rotVec = (v: Vec, a: number): Vec => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];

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

const METAL_POS = [0, 0.08, 0.2, 0.3, 0.42, 0.5, 0.58, 0.7, 0.8, 0.92, 1];
const METAL_SEQ = [0, 2, 1, 0, 1, 0, 2, 1, 0, 1, 0];

/** Circular-brushed metal: two bright lobes that follow the light angle `a`. */
export function metal(c: Ctx2D, x: number, y: number, a: number, t: Tone): CanvasGradient {
  const g = c.createConicGradient(a, x, y);
  for (let i = 0; i < METAL_POS.length; i++) g.addColorStop(METAL_POS[i], t[METAL_SEQ[i]]);
  return g;
}

/** A wheel of n teeth on the origin, with `spokes` crossings cut out (0 for a solid wheel). */
export function gearPath(r: number, n: number, depth: number, spokes: number): Path2D {
  const p = new Path2D();
  const st = TAU / n;
  const ri = r - depth;
  const pt = (rr: number, aa: number) => p.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
  for (let i = 0; i < n; i++) {
    const a = i * st;
    pt(ri, a);
    pt(r, a + st * 0.2);
    pt(r, a + st * 0.45);
    pt(ri, a + st * 0.65);
  }
  p.closePath();
  if (spokes) {
    const sa = TAU / spokes;
    const r0 = r * 0.27;
    const r1 = ri - r * 0.13;
    const g1 = 0.1;
    const g0 = 0.3;
    for (let k = 0; k < spokes; k++) {
      const a0 = k * sa;
      const a1 = (k + 1) * sa;
      p.moveTo(Math.cos(a0 + g1) * r1, Math.sin(a0 + g1) * r1);
      p.arc(0, 0, r1, a0 + g1, a1 - g1);
      p.arc(0, 0, r0, a1 - g0, a0 + g0, true);
      p.closePath();
    }
  }
  return p;
}

/** A ratchet or escape wheel of n saw teeth on the origin. */
export function sawPath(r: number, n: number, depth: number): Path2D {
  const p = new Path2D();
  const st = TAU / n;
  for (let i = 0; i < n; i++) {
    const a = i * st;
    p.lineTo(Math.cos(a) * (r - depth), Math.sin(a) * (r - depth));
    p.lineTo(Math.cos(a + st * 0.85) * r, Math.sin(a + st * 0.85) * r);
  }
  p.closePath();
  return p;
}

function fillDisc(c: Ctx2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

/** A ruby in a gold chaton; `glow` lifts its heart. */
export function jewel(c: Ctx2D, x: number, y: number, r: number, glow: boolean) {
  c.fillStyle = "rgba(0,0,0,0.45)";
  fillDisc(c, x, y, r * 2.05);
  c.fillStyle = metal(c, x, y, -0.8, GOLD);
  fillDisc(c, x, y, r * 1.85);
  c.fillStyle = "#2a0610";
  fillDisc(c, x, y, r * 1.12);
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r);
  g.addColorStop(0, glow ? "#ffd0d8" : "#ff8fa3");
  g.addColorStop(0.35, "#e0244f");
  g.addColorStop(0.8, "#8a0c2c");
  g.addColorStop(1, "#4a0416");
  c.fillStyle = g;
  fillDisc(c, x, y, r);
  c.fillStyle = "rgba(20,0,6,0.8)";
  fillDisc(c, x, y, r * 0.2);
  c.fillStyle = "rgba(255,255,255,0.75)";
  c.beginPath();
  c.ellipse(x - r * 0.38, y - r * 0.42, r * 0.26, r * 0.14, -0.7, 0, TAU);
  c.fill();
}

/** A blued screw in a polished sink, its slot at angle `a`. */
export function screw(c: Ctx2D, x: number, y: number, r: number, a: number) {
  c.fillStyle = "rgba(0,0,0,0.5)";
  fillDisc(c, x, y, r * 1.3);
  c.strokeStyle = "rgba(255,255,255,0.35)";
  c.lineWidth = Math.max(0.6, r * 0.1);
  c.beginPath();
  c.arc(x, y, r * 1.22, 0.3, 2.2);
  c.stroke();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, "#8fb4ff");
  g.addColorStop(0.3, "#3a62d6");
  g.addColorStop(0.75, "#1a2f86");
  g.addColorStop(1, "#0b1444");
  c.fillStyle = g;
  fillDisc(c, x, y, r);
  c.strokeStyle = "#060a22";
  c.lineWidth = Math.max(1, r * 0.26);
  c.lineCap = "butt";
  c.beginPath();
  c.moveTo(x - Math.cos(a) * r * 0.92, y - Math.sin(a) * r * 0.92);
  c.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
  c.stroke();
}

/** A star of light of size s and alpha a, in colour `col` ("r,g,b"); the caller sets the composite. */
export function star(c: Ctx2D, x: number, y: number, s: number, a: number, col: string) {
  c.save();
  c.translate(x, y);
  c.rotate(0.35);
  c.globalAlpha = a;
  const g = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.6);
  g.addColorStop(0, `rgba(${col},1)`);
  g.addColorStop(0.3, `rgba(${col},0.45)`);
  g.addColorStop(1, `rgba(${col},0)`);
  c.fillStyle = g;
  fillDisc(c, 0, 0, s * 0.6);
  for (let i = 0; i < 2; i++) {
    const lg = c.createLinearGradient(-s * 1.6, 0, s * 1.6, 0);
    lg.addColorStop(0, `rgba(${col},0)`);
    lg.addColorStop(0.5, `rgba(${col},0.95)`);
    lg.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = lg;
    c.fillRect(-s * 1.6, -Math.max(0.5, s * 0.045), s * 3.2, Math.max(1, s * 0.09));
    c.rotate(Math.PI / 2);
  }
  c.restore();
}
