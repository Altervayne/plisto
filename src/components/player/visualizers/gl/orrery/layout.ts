/*
 * The Orrery's system and where it sits: the bodies, the orbits packed to the room the stage leaves, the comet's
 * wire, the seeded specks and belt rocks, and each planet's first place. Pure, in CSS pixels with a top-left origin.
 *
 * The room a planet can be seen in is the mask's width down to the floor. Bodies drop from the outside (Neptune,
 * Uranus, then the belt) when the planets would get too small, and the moons' swing shares whatever room is left.
 */

// -- Local Imports --
import { TAU, clampTo, distToRect, grow, seeded } from "./shapes";

// -- Type Imports --
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** A body: its period in Earth years, its radius at full size, the reach nothing else may enter, its moons' swing. */
export interface Body {
  id: string;
  P: number;
  R: number;
  hard?: number;
  moons?: number;
  cols?: [string, string, string];
}

export const BODIES: readonly Body[] = [
  { id: "mercury", P: 0.24, R: 7, cols: ["#f4f1ea", "#a09a92", "#3a3632"] },
  { id: "venus", P: 0.62, R: 11, cols: ["#fffbe8", "#ecd596", "#8a6524"] },
  { id: "earth", P: 1, R: 12, moons: 10, cols: ["#d6ebff", "#2e6fd6", "#0a1c4a"] },
  { id: "mars", P: 1.88, R: 9, moons: 7, cols: ["#ffcfae", "#c9532b", "#4a160a"] },
  { id: "belt", P: 4.6, R: 5 },
  { id: "jupiter", P: 11.86, R: 30, moons: 36, cols: ["#fff3e0", "#dcae80", "#5b3a1e"] },
  { id: "saturn", P: 29.46, R: 23, hard: 40, moons: 12, cols: ["#fff8dc", "#e2c98a", "#62501f"] },
  { id: "uranus", P: 84, R: 16, hard: 24, moons: 10, cols: ["#f3fffc", "#93dcd4", "#1d5058"] },
  { id: "neptune", P: 164.8, R: 15, moons: 10, cols: ["#dbe5ff", "#3a5ee0", "#0b1450"] },
];

// Each disc's turn per unit of crank, compressed so the outer discs still visibly move.
export const RATIO = BODIES.map((b) => Math.pow(1 / b.P, 0.62));

export interface Speck {
  a: number;
  r: number;
  z: number;
  k: number;
}

export interface Rock {
  a: number;
  d: number;
  z: number;
  t: number;
  c: number;
}

export interface OrreryLayout {
  cx: number;
  cy: number;
  // The scale of the furniture and the sun, and of the planets.
  s: number;
  ps: number;
  n: number;
  // The BODIES index at each stack position, innermost first.
  ids: number[];
  corner: boolean;
  medal: number;
  // The bezel's radius and the rays' length.
  rb: number;
  ray: number;
  radii: number[];
  edges: number[];
  specks: Speck[][];
  rocks: Rock[];
  // The room the planets are seen in.
  V: VisRect;
  comet: { a: number; e: number; tilt: number };
}

/** What the packing reads from the stage. */
export interface Room {
  W: number;
  H: number;
  cover: VisRect;
  radius: number;
  corner: boolean;
  mask: VisRect | null;
  // The y of the seek bar's top edge, or null.
  floor: number | null;
}

const hardOf = (b: Body) => b.hard || b.R;

/** The length a list of bodies needs from the first centre to the last reach, at planet scale 1. */
function need(list: number[]) {
  let t = BODIES[list[0]].R;
  for (let i = 0; i + 1 < list.length; i++) t += hardOf(BODIES[list[i]]) + hardOf(BODIES[list[i + 1]]) + 4;
  return t;
}

/** Packs the orbits round the cover (or the anchor's medallion) into the room the stage leaves. */
export function packOrbits(room: Room): OrreryLayout {
  const { W, H, corner } = room;
  const [x, y, w, h] = room.cover;
  const side = Math.min(w, h);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const s = clampTo(side / 400, 0.7, 1.2);
  const rad = Math.min(room.radius || 0, side / 2);
  // The bezel clears the cover's corners, or rings the medallion that stands in for it.
  const medal = corner ? side * 0.3 : 0;
  const rb = corner ? medal + 3 * s : Math.SQRT2 * (side / 2 - rad) + rad + 4;
  const ray = 24 * s;
  const m = room.mask;
  const bottom = room.floor == null ? H : room.floor - 6;
  const V: VisRect = m ? [m[0], 0, m[2], bottom] : [0, 0, W, bottom];
  const seen = (r: number) => {
    let n = 0;
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * TAU;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (px > V[0] + 6 && px < V[0] + V[2] - 6 && py > V[1] + 6 && py < V[1] + V[3] - 6) n++;
    }
    return n / 120;
  };
  const start = rb + ray + 4 * s;
  let reach = start;
  for (let r = start; r < Math.hypot(W, H); r += 4) if (seen(r) >= 0.12) reach = r;
  const space = reach - start;
  let ids = BODIES.map((_, i) => i);
  for (const drop of ["neptune", "uranus", "belt"]) if (space / need(ids) < 0.9) ids = ids.filter((i) => BODIES[i].id !== drop);
  const n = ids.length;
  const ps = clampTo(space / need(ids), 0.74, 1.15);
  let swing = 0;
  for (let i = 0; i + 1 < n; i++) swing += (BODIES[ids[i]].moons || 0) + (BODIES[ids[i + 1]].moons || 0);
  const mw = clampTo((space - ps * need(ids)) / (ps * swing), 0, 0.5);
  const radii = [start + BODIES[ids[0]].R * ps];
  const edges = [start - 2 * s];
  for (let i = 0; i + 1 < n; i++) {
    const a = BODIES[ids[i]];
    const b = BODIES[ids[i + 1]];
    edges.push(radii[i] + ps * (hardOf(a) + 2 + mw * (a.moons || 0)));
    radii.push(radii[i] + ps * (hardOf(a) + hardOf(b) + 4 + mw * ((a.moons || 0) + (b.moons || 0))));
  }
  const last = BODIES[ids[n - 1]];
  edges.push(radii[n - 1] + ps * (hardOf(last) + (last.moons || 0) * 0.6 + 6));

  // The comet's wire: a long ellipse with the sun at one focus, perihelion just outside Venus.
  const far = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy));
  const q = radii[1] + 10 * ps;
  const Q = far * 1.25;
  const tilt = cx > W / 2 ? 2.3 : 0.75;
  const rand = seeded(808);
  const specks: Speck[][] = [];
  for (let i = 0; i < n; i++) {
    const out: Speck[] = [];
    const r0 = edges[i];
    const r1 = edges[i + 1];
    const count = Math.round((r1 * r1 - r0 * r0) / (300 * s * s));
    for (let k = 0; k < count; k++) {
      out.push({ a: rand() * TAU, r: Math.sqrt(r0 * r0 + rand() * (r1 * r1 - r0 * r0)), z: (0.8 + rand() * rand() * 2.2) * s, k: 0.25 + rand() * 0.75 });
    }
    specks.push(out);
  }
  const rocks: Rock[] = [];
  for (let k = 0; k < 64; k++) {
    rocks.push({ a: (k / 64) * TAU + rand() * 0.08, d: (rand() - 0.5) * 7 * ps, z: (1 + rand() * rand() * 2.6) * ps, t: rand() * TAU, c: rand() });
  }
  return { cx, cy, s, ps, n, ids, corner, medal, rb, ray, radii, edges, specks, rocks, V, comet: { a: (q + Q) / 2, e: (Q - q) / (Q + q), tilt } };
}

/** What the planets keep off at their first place: the words, every control group (shown or not) and the tile. */
export function placementKeeps(rects: StageRects): VisRect[] {
  const keep: VisRect[] = [];
  for (const r of rects.hush) keep.push(grow(r, 20, 12));
  for (const c of rects.controls) keep.push(grow(c.rect, 16, 10));
  if (rects.tile) keep.push(grow(rects.tile, 10));
  return keep;
}

/** The margin a planet at stack position j keeps: its hard reach and 4 px. */
export const planetMargin = (L: OrreryLayout, j: number) => hardOf(BODIES[L.ids[j]]) * L.ps + 4;

/**
 * Each planet's first place, as its angle on the stage by BODIES index (the belt and dropped bodies keep their
 * default): where it is in view and off the keep-outs, the big ones first, spread apart.
 */
export function firstPlaces(L: OrreryLayout, keep: VisRect[]): Map<number, number> {
  const out = new Map<number, number>();
  const taken: number[] = [];
  const order = L.ids
    .map((_, j) => j)
    .filter((j) => BODIES[L.ids[j]].cols)
    .sort((a, b) => BODIES[L.ids[b]].R - BODIES[L.ids[a]].R);
  const V = L.V;
  for (const j of order) {
    const r = L.radii[j];
    const m = planetMargin(L, j);
    let bestQ = 0;
    let bestD = -Infinity;
    for (let k = 0; k < 180; k++) {
      const q = (k / 180) * TAU;
      const x = L.cx + Math.cos(q) * r;
      const y = L.cy + Math.sin(q) * r;
      let d = Math.min(x - V[0], V[0] + V[2] - x, y - V[1], V[1] + V[3] - y) - m;
      for (const rr of keep) d = Math.min(d, distToRect(x, y, rr) - m);
      for (const t of taken) d = Math.min(d, Math.abs(Math.atan2(Math.sin(q - t), Math.cos(q - t))) * 50);
      if (d > bestD) {
        bestD = d;
        bestQ = q;
      }
    }
    out.set(L.ids[j], bestQ);
    taken.push(bestQ);
  }
  return out;
}
