/*
 * The Perpetual Aqueduct's stonework, built once as Path2D in iso units: wall faces, arches, coursed masonry,
 * voussoirs and the wear that follows the water (wet streaks, moss, vines). The arcade under the first leg and
 * the bridge spans between the towers are walls with openings whose reveals show the wall's thickness.
 */

// -- Local Imports --
import { addPoly, P, poly } from "./iso";

// -- Type Imports --
import type { Box, Face, Pt } from "./iso";

type Rnd = () => number;
// A wet streak: where along the face, how far down, how wide.
type Streak = [number, number, number];
// A moss tuft or leaf: x, y, radius.
export type Blob = [number, number, number];
export type Vine = { x: number; y: number; len: number; ph: number; leaves: Blob[] };

export interface Wear {
  streaks: Streak[];
  moss: Blob[];
  vines: Vine[];
}

/** A wall with openings: the arcade or a bridge span. */
export interface Wall extends Wear {
  F: Face;
  wall: Path2D;
  inner: Path2D;
  recess: Path2D;
  courses: Path2D;
  vous: Path2D;
  bands: Path2D;
  chips: Path2D;
  patch: { p: Path2D; grid: Path2D } | null;
  outline: Path2D;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  clipS: Path2D | null;
  clipE: Path2D | null;
}

export function face(p0: Pt, p1: Pt, h: number, len: number): Face {
  const ux = p1[0] - p0[0];
  const uy = p1[1] - p0[1];
  return { p0, ux, uy, h, len, at: (s, v) => [p0[0] + ux * s, p0[1] + uy * s + v] };
}
export const facePoly = (F: Face, v0 = 0, v1 = F.h): Pt[] => [F.at(0, v0), F.at(1, v0), F.at(1, v1), F.at(0, v1)];

export function archPts(F: Face, s0: number, s1: number, vTop: number, vBot: number, n = 12, rise = 0): Pt[] {
  const rU = (s1 - s0) / 2;
  const rV = rise || rU * F.len;
  const sc = (s0 + s1) / 2;
  const vs = vTop + rV;
  const pts = [F.at(s0, vBot), F.at(s0, vs)];
  for (let j = 1; j < n; j++) {
    const th = Math.PI - (j * Math.PI) / n;
    pts.push(F.at(sc + rU * Math.cos(th), vs - rV * Math.sin(th)));
  }
  pts.push(F.at(s1, vs), F.at(s1, vBot));
  return pts;
}

function ringPts(F: Face, sc: number, vc: number, r: number, n = 16): Pt[] {
  const pts: Pt[] = [];
  for (let j = 0; j < n; j++) {
    const th = (j * 2 * Math.PI) / n;
    pts.push(F.at(sc + (r * Math.cos(th)) / F.len, vc + r * Math.sin(th)));
  }
  return pts;
}

/** Courses with staggered head joints; joints drift so no two rows repeat. */
export function masonry(rnd: Rnd, F: Face, rowH: number, block: number, path?: Path2D, v0 = 0, v1 = F.h): Path2D {
  const p = path ?? new Path2D();
  let r = 0;
  for (let v = v0; v < v1 - 0.01; v += rowH, r++) {
    if (v > v0) {
      p.moveTo(...F.at(0, v));
      p.lineTo(...F.at(1, v));
    }
    let s = ((r % 2) * 0.5 + rnd() * 0.3) * block;
    while (s < F.len) {
      const vb = Math.min(v1, v + rowH);
      p.moveTo(...F.at(s / F.len, v));
      p.lineTo(...F.at(s / F.len, vb));
      s += block * (0.75 + rnd() * 0.5);
    }
  }
  return p;
}

/** Voussoir joints fanning round an arch head. */
export function voussoirs(F: Face, s0: number, s1: number, vTop: number, depth: number, path: Path2D, rise = 0) {
  const rU = (s1 - s0) / 2;
  const rV = rise || rU * F.len;
  const sc = (s0 + s1) / 2;
  const vs = vTop + rV;
  const n = Math.max(5, Math.round(rV * 26));
  for (let j = 0; j <= n; j++) {
    const th = Math.PI - (j * Math.PI) / n;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    path.moveTo(...F.at(sc + rU * c, vs - rV * sn));
    path.lineTo(...F.at(sc + (rU + depth / F.len) * c, vs - (rV + depth) * sn));
  }
  const outer: Pt[] = [];
  for (let j = 0; j <= 16; j++) {
    const th = Math.PI - (j * Math.PI) / 16;
    outer.push(F.at(sc + (rU + depth / F.len) * Math.cos(th), vs - (rV + depth) * Math.sin(th)));
  }
  path.moveTo(...outer[0]);
  for (const q of outer) path.lineTo(...q);
}

/** Wear on a wall face: wet streaks from the channel, moss where they end, vines from the top. */
export function wear(rnd: Rnd, F: Face, nStreak: number, nMoss: number, nVine: number, vineLen: number): Wear {
  const streaks: Streak[] = [];
  const moss: Blob[] = [];
  const vines: Vine[] = [];
  for (let i = 0; i < nStreak; i++) {
    streaks.push([0.04 + rnd() * 0.92, Math.min(F.h, 0.35 + rnd() * 1.1), (0.05 + rnd() * 0.07) / F.len]);
  }
  const tuft = (s: number, v: number, n: number, spread: number) => {
    for (let k = 0; k < n; k++) {
      const p = F.at(s + ((rnd() - 0.5) * spread) / F.len, v + (rnd() - 0.5) * spread * 0.5);
      moss.push([p[0], p[1], 0.01 + rnd() * 0.022]);
    }
  };
  for (let i = 0; i < nMoss; i++) {
    const top = rnd() < 0.5;
    tuft(rnd(), top ? 0.08 + rnd() * 0.12 : F.h - rnd() * 0.25, 5 + ((rnd() * 6) | 0), 0.16);
  }
  for (const st of streaks) tuft(st[0], st[1] * 0.9, 6, 0.1);
  for (let i = 0; i < nVine; i++) {
    const p = F.at(0.03 + rnd() * 0.94, 0.04);
    const len = vineLen * (0.25 + rnd());
    const leaves: Blob[] = [];
    for (let k = 0; k < 4 + len * 8; k++) leaves.push([rnd(), (rnd() - 0.5) * 0.06, 0.016 + rnd() * 0.02]);
    vines.push({ x: p[0], y: p[1], len, ph: rnd() * 6.3, leaves });
  }
  return { streaks, moss, vines };
}

function bounds(F: Face) {
  const pts = facePoly(F);
  return {
    outline: poly(pts),
    x0: Math.min(...pts.map((p) => p[0])),
    x1: Math.max(...pts.map((p) => p[0])),
    y0: Math.min(pts[0][1], pts[1][1]),
    y1: Math.max(pts[2][1], pts[3][1]),
  };
}

/** Adds an opening to a wall, and its reveal offset by D, deeper at the foot of an arch. */
function cutHole(wall: Path2D, inner: Path2D, hole: Pt[], D: Pt, ring: boolean) {
  addPoly(wall, hole);
  addPoly(inner, hole);
  const foot = (i: number) => !ring && (i === 0 || i === hole.length - 1);
  addPoly(
    inner,
    hole.map((p, i): Pt => [p[0] + D[0], p[1] + D[1] + (foot(i) ? 0.3 : 0)]),
  );
}

/**
 * The arcade under the first leg: an upper tier of small arches, a string course, then deep bays whose arch
 * holds two smaller arches and a round window.
 */
export function arcade(rnd: Rnd, F: Face, nBays: number, D: Pt, patchAt: number): Wall {
  const wall = new Path2D();
  const inner = new Path2D();
  const recess = new Path2D();
  const courses = new Path2D();
  const vous = new Path2D();
  const bands = new Path2D();
  const chips = new Path2D();
  addPoly(wall, facePoly(F));
  const holes: { pts: Pt[]; ring: boolean }[] = [];
  const bay = 1 / nBays;
  const pw = 0.2 * bay;
  for (let i = 0; i < nBays; i++) {
    const b0 = i * bay;
    const b1 = (i + 1) * bay;
    const nu = F.len * bay > 0.7 ? 3 : 2;
    const gap = 0.16 * bay;
    const w = (bay - gap * (nu + 1)) / nu;
    for (let j = 0; j < nu; j++) {
      const s0 = b0 + gap + j * (w + gap);
      holes.push({ pts: archPts(F, s0, s0 + w, 0.16, 0.58, 8), ring: false });
      voussoirs(F, s0, s0 + w, 0.16, 0.045, vous);
    }
    // The big arch is a recess; two arches and an oculus go through.
    const s0 = b0 + pw / 2;
    const s1 = b1 - pw / 2;
    const sc = (s0 + s1) / 2;
    const vt = 0.82;
    const rV = ((s1 - s0) / 2) * F.len;
    addPoly(recess, archPts(F, s0, s1, vt, F.h, 16));
    voussoirs(F, s0, s1, vt, 0.08, vous);
    const colW = 0.07 * bay;
    const ins = 0.05 * bay;
    const v2 = vt + rV * 0.95;
    holes.push({ pts: archPts(F, s0 + ins, sc - colW / 2, v2, F.h, 10), ring: false });
    holes.push({ pts: archPts(F, sc + colW / 2, s1 - ins, v2, F.h, 10), ring: false });
    holes.push({ pts: ringPts(F, sc, vt + rV * 0.62, Math.min(0.07, rV * 0.22), 14), ring: true });
  }
  for (const h of holes) cutHole(wall, inner, h.pts, D, h.ring);
  masonry(rnd, F, 0.12, 0.3, courses);
  addPoly(bands, [F.at(0, 0), F.at(1, 0), F.at(1, 0.07), F.at(0, 0.07)]);
  addPoly(bands, [F.at(0, 0.66), F.at(1, 0.66), F.at(1, 0.73), F.at(0, 0.73)]);
  // Missing face stones.
  for (let i = 0; i < 4; i++) {
    const s = 0.05 + rnd() * 0.9;
    const v = 0.1 + rnd() * 0.5;
    const bw = 0.2 / F.len;
    addPoly(chips, [F.at(s, v), F.at(s + bw, v), F.at(s + bw, v + 0.1), F.at(s, v + 0.1)]);
  }
  // A brick repair.
  const s = patchAt;
  const v = 1.05;
  const bw = 0.42 / F.len;
  const p = new Path2D();
  const grid = new Path2D();
  addPoly(p, [F.at(s, v), F.at(s + bw, v), F.at(s + bw, v + 0.5), F.at(s, v + 0.5)]);
  for (let r = 0, vv = v; vv < v + 0.5; vv += 0.055, r++) {
    grid.moveTo(...F.at(s, vv));
    grid.lineTo(...F.at(s + bw, vv));
    for (let ss = s + ((r % 2) * 0.05) / F.len; ss < s + bw; ss += 0.1 / F.len) {
      grid.moveTo(...F.at(ss, vv));
      grid.lineTo(...F.at(ss, vv + 0.055));
    }
  }
  return {
    F,
    wall,
    inner,
    recess,
    courses,
    vous,
    bands,
    chips,
    patch: { p, grid },
    ...wear(rnd, F, 3 + nBays, 8 + nBays * 3, 3 + nBays * 2, 0.8),
    ...bounds(F),
    clipS: null,
    clipE: null,
  };
}

/**
 * A bridge between the towers: one flat arch under the trough. The stretch near its start lies behind the leg
 * before it and the rest in front of the tower it lands on, so each part has its own clip.
 */
export function span(rnd: Rnd, F: Face, D: Pt): Wall {
  const wall = new Path2D();
  const inner = new Path2D();
  const courses = new Path2D();
  const vous = new Path2D();
  const bands = new Path2D();
  addPoly(wall, facePoly(F));
  const pier = 0.17 / F.len;
  cutHole(wall, inner, archPts(F, pier, 1 - pier, 0.12, F.h, 16, 0.3), D, false);
  voussoirs(F, pier, 1 - pier, 0.12, 0.06, vous, 0.3);
  masonry(rnd, F, 0.11, 0.24, courses);
  addPoly(bands, [F.at(0, 0), F.at(1, 0), F.at(1, 0.055), F.at(0, 0.055)]);
  const half = (u0: number, u1: number) => poly([F.at(u0, -0.4), F.at(u1, -0.4), F.at(u1, F.h + 0.4), F.at(u0, F.h + 0.4)]);
  return {
    F,
    wall,
    inner,
    recess: new Path2D(),
    courses,
    vous,
    bands,
    chips: new Path2D(),
    patch: null,
    ...wear(rnd, F, 2, 3, 3, 0.45),
    ...bounds(F),
    clipS: half(-0.3, 0.72),
    clipE: half(0.72, 1.3),
  };
}

export function box(a0: number, a1: number, b0: number, b1: number, zt: number, zb: number): Box {
  const pts = [P(a0, b1, zt), P(a0, b0, zt), P(a1, b0, zt), P(a1, b1, zt), P(a0, b1, zb), P(a0, b0, zb), P(a1, b0, zb)];
  return {
    top: poly([P(a0, b0, zt), P(a1, b0, zt), P(a1, b1, zt), P(a0, b1, zt)]),
    left: poly([P(a0, b0, zt), P(a0, b1, zt), P(a0, b1, zb), P(a0, b0, zb)]),
    right: poly([P(a0, b0, zt), P(a1, b0, zt), P(a1, b0, zb), P(a0, b0, zb)]),
    y0: Math.min(...pts.map((p) => p[1])),
    y1: Math.max(...pts.map((p) => p[1])),
    key: a0 + b0,
    pts,
  };
}
