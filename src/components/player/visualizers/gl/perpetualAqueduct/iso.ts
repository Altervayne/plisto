/*
 * The Perpetual Aqueduct's shared vocabulary: the isometric projection, colour helpers and the shapes every
 * module trades in. Iso point P(a, b, z): a runs right-up, b runs left-up, z is a drop in screen units.
 */

export type Pt = [number, number];
export type Rgb = [number, number, number];
// A screen box in iso units: x0, y0, x1, y1.
export type Bounds = [number, number, number, number];

export const C30 = 0.866;
export const RD: Pt = [C30, -0.5];
export const LD: Pt = [-C30, -0.5];

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const mul = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];
export const col = (c: Rgb, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export const P = (a: number, b: number, z = 0): Pt => [(a - b) * C30, -(a + b) * 0.5 + z];

export function addPoly(path: Path2D, pts: Pt[]) {
  path.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
  path.closePath();
}
export const poly = (pts: Pt[]) => {
  const p = new Path2D();
  addPoly(p, pts);
  return p;
};
export const flat = (a0: number, a1: number, b0: number, b1: number, z: number): Pt[] => [
  P(a0, b0, z),
  P(a1, b0, z),
  P(a1, b1, z),
  P(a0, b1, z),
];

/** A seeded LCG, so the masonry, the surroundings and the spray are the same on every run. */
export function createRnd(seed0: number) {
  let seed = seed0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** A vertical face hanging h below the edge p0 -> p1; len is the edge length in iso units. */
export interface Face {
  p0: Pt;
  ux: number;
  uy: number;
  h: number;
  len: number;
  at: (s: number, v: number) => Pt;
}

/** An iso box: three visible faces and its screen extent. */
export interface Box {
  top: Path2D;
  left: Path2D;
  right: Path2D;
  y0: number;
  y1: number;
  key: number;
  pts: Pt[];
}

/** One frame's colours, signal and helpers, shared by every drawing module. */
export interface Look {
  L: number;
  t: number;
  loud: number;
  splash: number;
  terrace: boolean;
  splashPeak: number;
  beatAge: number;
  floodE: number;
  fallBoost: number;
  bassE: number;
  flow: number;
  fallPh: number;
  polyAng: number;
  doorGlow: number;
  birdE: number;
  birdTurn: number;
  wAng: number;
  fogC: Rgb;
  fog: (c: Rgb, d: number) => Rgb;
  skyT: Rgb;
  skyH: Rgb;
  glowC: Rgb;
  discC: Rgb;
  cloudC: Rgb;
  ridge0: Rgb;
  ridge1: Rgb;
  ridge2: Rgb;
  lakeFar: Rgb;
  lakeNear: Rgb;
  lakeHi: Rgb;
  birdC: Rgb;
  puntC: Rgb;
  reedC: Rgb;
  cypC: Rgb;
  moteC: Rgb;
  paper: Rgb;
  sTop: Rgb;
  sL: Rgb;
  sR: Rgb;
  sIn: Rgb;
  lineC: string;
  lineD: string;
  wet: Rgb;
  lime: Rgb;
  brick: Rgb;
  roofL: Rgb;
  roofR: Rgb;
  iron: Rgb;
  warm: Rgb;
  figC: Rgb;
  mossC: string;
  vineC: string;
  mossK: number;
  wBase: Rgb;
  wDeep: Rgb;
  wCol: Rgb;
  foam: Rgb;
  wood: Rgb;
  woodD: Rgb;
  // Whether a point lies within p of a keep-out.
  inKeep: (px: number, py: number, p: number) => boolean;
  // 1 in the open, falling to 0 over the words and the controls.
  clear: (px: number, py: number) => number;
  // Whether a box comes near a solid: a keep-out, the cover or the structure.
  blocked: (bx: number, by: number, bw: number, bh: number) => boolean;
}
