/*
 * The physics behind Shatter, framework-free: five straight saw cuts through the unit panel, the blow a beat lands
 * at one point, and the spring that drags each piece home until it locks. Offsets are css px on the panel, the lift
 * off the wall is unitless (1 is a slab standing a hand proud).
 *
 * Lift grows as the blow to the power 1.8 and the throw as 1.3, each easing off past a knee, so a quiet beat only
 * knocks the panel, the drop stands the slabs up high, and even the loudest stretch still differs blow to blow.
 */

// -- Local Imports --
import { clamp, dRect, rng } from "../shared/concrete";

// -- Type Imports --
import type { Follower } from "../shared/concrete";
import type { Home } from "../shared/coverPlay";
import type { VisRect } from "../../../../../visRuntime/protocol";

export type Pt = [number, number];

export interface Chip {
  // The edge it sits on, how far along it, its size in px and its lean.
  e: number;
  s: number;
  size: number;
  skew: number;
}

export interface Piece {
  poly: Pt[];
  cx: number;
  cy: number;
  // Share of the panel against the mean piece.
  m: number;
  kk: number;
  dmp: number;
  x: number;
  y: number;
  z: number;
  a: number;
  vx: number;
  vy: number;
  vz: number;
  va: number;
  out: boolean;
  chips: Chip[];
}

// The highest a piece stands off the wall and the deepest it sinks.
export const LIFT_MAX = 2.6;
export const SINK_MAX = 0.6;
// The farthest a piece travels, as a share of the panel: centred, and on the small corner tile.
const REACH = 0.2;
const REACH_CORNER = 0.45;

/** Splits a polygon by the line through p with direction d; returns the sides that have area. */
function split(poly: Pt[], p: Pt, d: Pt): Pt[][] {
  const side = (q: Pt) => (q[0] - p[0]) * d[1] - (q[1] - p[1]) * d[0];
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i];
    const v = poly[(i + 1) % poly.length];
    const su = side(u);
    const sv = side(v);
    (su >= 0 ? a : b).push(u);
    if (su >= 0 !== sv >= 0) {
      const t = su / (su - sv);
      const m: Pt = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
      a.push(m);
      b.push(m);
    }
  }
  return [a, b].filter((q) => q.length >= 3);
}

function area(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const v = poly[(i + 1) % poly.length];
    s += poly[i][0] * v[1] - v[0] * poly[i][1];
  }
  return Math.abs(s) / 2;
}

/** Whether (x, y) lies inside the polygon, by the even-odd rule. */
export function inside(poly: Pt[], x: number, y: number): boolean {
  let k = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) k = !k;
  }
  return k;
}

/**
 * Five straight saw cuts through the unit square, from a fixed seed. A heavy slab takes less of a throw and is
 * pulled home by a softer spring, so it is the last to lock.
 */
export function cutPanel(): Piece[] {
  const r = rng(41);
  let polys: Pt[][] = [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  ];
  for (let k = 0; k < 5; k++) {
    const p: Pt = [0.2 + 0.6 * r(), 0.2 + 0.6 * r()];
    const ang = (k * 0.63 + r() * 0.5) * Math.PI;
    polys = polys.flatMap((q) => split(q, p, [Math.cos(ang), Math.sin(ang)]));
  }
  const mean = 1 / polys.length;
  return polys.map((poly) => {
    const cx = poly.reduce((s, q) => s + q[0], 0) / poly.length;
    const cy = poly.reduce((s, q) => s + q[1], 0) / poly.length;
    const m = clamp(area(poly) / mean, 0.15, 3.5);
    const kk = 55 / Math.pow(m, 0.8);
    return { poly, cx, cy, m, kk, dmp: 2 * Math.sqrt(kk) * 0.85, x: 0, y: 0, z: 0, a: 0, vx: 0, vy: 0, vz: 0, va: 0, out: false, chips: [] };
  });
}

/** Lift and throw for a blow of `amt` px on a panel `w` px wide. */
export function blowCurve(amt: number, w: number): { up: number; out: number } {
  const q = amt / w;
  return {
    up: (w * 0.75 * Math.pow(q, 1.8)) / (1 + Math.pow(q / 5, 1.8)),
    out: (w * 0.95 * Math.pow(q, 1.3)) / (1 + Math.pow(q / 6, 1.3)),
  };
}

/**
 * A blow at (bx, by) on the unit panel. The piece under it is driven in; the rest lift and fly out from it, the
 * nearest hardest, each by its mass. `far` lengthens the throw only, never the lift. A piece launched toward the
 * words keeps a quarter of its throw.
 */
export function strike(pieces: Piece[], hm: Home, hush: VisRect[], bx: number, by: number, amt: number, deep: boolean, far = 1) {
  const { up, out: raw } = blowCurve(amt, hm.w);
  const out = raw * far;
  for (const p of pieces) {
    const dx = p.cx - bx;
    const dy = p.cy - by;
    const d = Math.hypot(dx, dy);
    const n = d || 1;
    const near = 1 / (0.28 + d * 1.6);
    const mass = 1 / Math.sqrt(p.m);
    if (deep && inside(p.poly, bx, by)) {
      p.vz -= amt * 0.012 * mass;
      p.out = true;
      continue;
    }
    // The throw opens the seams; the lift carries the rest of the blow, so the middle stays readable at the drop.
    let v = out * near * mass * 0.3;
    const lx = hm.x + (p.cx + (dx / n) * 0.35) * hm.w;
    const ly = hm.y + (p.cy + (dy / n) * 0.35) * hm.h;
    if (hush.some((r) => dRect(lx, ly, r) < 4)) v *= 0.25;
    p.vx += (dx / n) * v;
    p.vy += (dy / n) * v;
    p.vz += up * 0.0095 * near * mass;
    p.va += (dx * 0.6 - dy * 0.4) * v * 0.006;
    p.out = true;
  }
}

/** A landed beat: where it struck on the unit panel, its weight, and the stream the grit off it is drawn from. */
export interface Landing {
  hit: Pt;
  weight: number;
  r: () => number;
}

/**
 * Lands the follower's beat, if one fired this frame, as a blow at a seeded point; then a bass hit knocks the
 * pieces near the last blow. `hit` carries the last struck point between frames.
 */
export function landBeat(pieces: Piece[], fol: Follower, bassHit: number, on: boolean, hm: Home, hush: VisRect[], corner: boolean, hit: Pt): Landing | null {
  let landed: Landing | null = null;
  if (on && fol.fired) {
    const r = rng(fol.n * 7919 + 13);
    hit[0] = 0.22 + 0.56 * r();
    hit[1] = 0.22 + 0.56 * r();
    const weight = Math.min(1.3, fol.hit) * (1 + 0.6 * clamp(fol.surge, 0, 1));
    // A light beat in a quiet passage only knocks the panel; the drop throws it open.
    strike(pieces, hm, hush, hit[0], hit[1], hm.w * (0.4 + 4 * weight * weight) * (0.25 + 0.75 * fol.loud), true, corner ? 1.7 : 1);
    landed = { hit: [hit[0], hit[1]], weight, r };
  }
  if (on && bassHit > 0.5) strike(pieces, hm, hush, hit[0], hit[1], hm.w * 0.3 * bassHit, false);
  return landed;
}

/** The screen box of a piece at an offset and lift, grown by its height off the wall and its shadow. */
function boxOf(p: Piece, hm: Home, x: number, y: number, z: number): VisRect {
  const sc = 1 + 0.07 * Math.max(0, z);
  const ox = hm.x + p.cx * hm.w + x;
  const oy = hm.y + p.cy * hm.h + y;
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (const q of p.poly) {
    const X = ox + (q[0] - p.cx) * hm.w * sc;
    const Y = oy + (q[1] - p.cy) * hm.h * sc;
    x0 = Math.min(x0, X);
    y0 = Math.min(y0, Y);
    x1 = Math.max(x1, X);
    y1 = Math.max(y1, Y);
  }
  const th = 2 + 18 * Math.max(0, z);
  return [x0, y0, x1 - x0 + th, y1 - y0 + th];
}

const overlap = (a: VisRect, r: VisRect) =>
  Math.max(0, Math.min(a[0] + a[2], r[0] + r[2]) - Math.max(a[0], r[0])) * Math.max(0, Math.min(a[1] + a[3], r[1] + r[3]) - Math.max(a[1], r[1]));

/** A piece is held only where it reaches further under a stop than it does at home, so a seated one can still be thrown off. */
function blocked(p: Piece, hm: Home, stops: VisRect[]): boolean {
  if (Math.hypot(p.x, p.y) <= 0.5) return false;
  const box = boxOf(p, hm, p.x, p.y, p.z);
  const base = boxOf(p, hm, 0, 0, 0);
  return stops.some((r) => overlap(box, r) > overlap(base, r) + 1);
}

/**
 * Steps every piece's spring by `dt` and returns the pieces that locked home this frame. `home` stiffens the springs
 * so a cut seats the panel at once. Each piece travels at most its reach and is held short of the stops.
 */
export function settle(pieces: Piece[], dt: number, hm: Home, stops: VisRect[], corner: boolean, home: boolean): Piece[] {
  const locked: Piece[] = [];
  const most = hm.w * (corner ? REACH_CORNER : REACH);
  // Substeps keep the stiff spring of a small piece stable at a long frame.
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  for (const p of pieces) {
    const kk = home ? p.kk * 4 : p.kk;
    const dmp = home ? p.dmp * 2 : p.dmp;
    for (let i = 0; i < n; i++) {
      p.vx += (-kk * p.x - dmp * p.vx) * h;
      p.vy += (-kk * p.y - dmp * p.vy) * h;
      p.vz += (-kk * p.z - dmp * p.vz) * h;
      p.va += (-kk * p.a - dmp * p.va) * h;
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.z += p.vz * h;
      p.a += p.va * h;
    }
    p.z = clamp(p.z, -SINK_MAX, LIFT_MAX);
    const reach = Math.hypot(p.x, p.y);
    if (reach > most) {
      p.x *= most / reach;
      p.y *= most / reach;
      if (p.vx * p.x + p.vy * p.y > 0) {
        p.vx *= 0.5;
        p.vy *= 0.5;
      }
    }
    for (let i = 0; i < 8 && blocked(p, hm, stops); i++) {
      p.x *= 0.8;
      p.y *= 0.8;
      p.z *= 0.92;
      if (p.vx * p.x > 0) p.vx *= 0.3;
      if (p.vy * p.y > 0) p.vy *= 0.3;
    }
    const off = Math.hypot(p.x, p.y) + Math.abs(p.z) * 40;
    if (p.out && off < 1.5 && Math.hypot(p.vx, p.vy) + Math.abs(p.vz) * 40 < hm.w * 0.5) {
      p.out = false;
      p.x = p.y = p.z = p.a = p.vx = p.vy = p.vz = p.va = 0;
      locked.push(p);
    }
  }
  return locked;
}
