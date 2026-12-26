/*
 * Keeps Shatter's slabs off each other. A slab travels on a straight line from its seat to its open place, turning as
 * it goes, and every slab is the same share of the way there, so a pair can be checked once, when the wall is built:
 * any travel that would bring two edges together is cut back until it does not. What is left between neighbours at
 * each share is the room a shock may use.
 */

// -- Type Imports --
import type { Pt } from "./blow";

export interface Travel {
  // The outline in its seat, and the centre it turns about.
  poly: Pt[];
  c: Pt;
  // Fully open: the shift and the turn. Cut back here.
  dx: number;
  dy: number;
  da: number;
  // The narrowest way to a neighbour at each of ROOM_STEPS + 1 shares of the travel.
  room: number[];
}

/** The shares of the travel a pair is checked at, less one. */
export const FIT_STEPS = 16;
export const ROOM_STEPS = 8;
// Room past this is of no use to a shock.
const ROOM_MAX = 24;
const PASSES = 80;
// The passes that may add parting, and the px each adds.
const PUSH_PASSES = 40;
const PART = 1.5;

/** A travelling outline at share u. */
export function outlineAt(t: Pick<Travel, "poly" | "c" | "dx" | "dy" | "da">, u: number): Pt[] {
  const ca = Math.cos(t.da * u);
  const sa = Math.sin(t.da * u);
  return t.poly.map((q): Pt => {
    const x = q[0] - t.c[0];
    const y = q[1] - t.c[1];
    return [t.c[0] + t.dx * u + x * ca - y * sa, t.c[1] + t.dy * u + x * sa + y * ca];
  });
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boundsOf(p: Pt[]): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of p) {
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x);
    b.y1 = Math.max(b.y1, y);
  }
  return b;
}

/** The distance from p to the segment ab, squared. */
function toSegment2(p: Pt, a: Pt, b: Pt): number {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
  return (p[0] - a[0] - ex * k) ** 2 + (p[1] - a[1] - ey * k) ** 2;
}

const turn = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function inside(p: Pt[], x: number, y: number): boolean {
  let k = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i];
    const b = p[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) k = !k;
  }
  return k;
}

/** The edges of p that come within `reach` of the box. */
function near(p: Pt[], box: Box, reach: number): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    if (Math.max(a[0], b[0]) < box.x0 - reach || Math.min(a[0], b[0]) > box.x1 + reach) continue;
    if (Math.max(a[1], b[1]) < box.y0 - reach || Math.min(a[1], b[1]) > box.y1 + reach) continue;
    out.push([a, b]);
  }
  return out;
}

/** The distance between two outlines up to `reach`: 0 when they cross or one holds the other. */
export function gapBetween(p: Pt[], q: Pt[], reach: number, pb = boundsOf(p), qb = boundsOf(q)): number {
  if (pb.x0 > qb.x1 + reach || qb.x0 > pb.x1 + reach || pb.y0 > qb.y1 + reach || qb.y0 > pb.y1 + reach) return reach;
  const mine = near(p, qb, reach);
  const theirs = near(q, pb, reach);
  let best = reach * reach;
  for (const [a, b] of mine) {
    for (const [c, d] of theirs) {
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return 0;
      best = Math.min(best, toSegment2(a, c, d), toSegment2(c, a, b), toSegment2(b, c, d), toSegment2(d, a, b));
    }
  }
  if (inside(q, p[0][0], p[0][1]) || inside(p, q[0][0], q[0][1])) return 0;
  return Math.sqrt(best);
}

/** The corners of p whose edges come within margin of q. */
function crowding(p: Pt[], q: Pt[], margin: number): Set<number> {
  const at = new Set<number>();
  const theirs = near(q, boundsOf(p), margin);
  const box = boundsOf(q);
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    const a = p[i];
    const b = p[j];
    if (Math.max(a[0], b[0]) < box.x0 - margin || Math.min(a[0], b[0]) > box.x1 + margin) continue;
    if (Math.max(a[1], b[1]) < box.y0 - margin || Math.min(a[1], b[1]) > box.y1 + margin) continue;
    for (const [c, d] of theirs) {
      const cross = turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
      if (!cross && Math.min(toSegment2(a, c, d), toSegment2(c, a, b), toSegment2(b, c, d), toSegment2(d, a, b)) >= margin * margin) continue;
      at.add(i);
      at.add(j);
    }
  }
  return at;
}

/**
 * Stands the seated outlines clear of each other: a jagged edge drawn back from its crack can still catch on its
 * neighbour, and the corners that do give way toward their own centre. `fixed` outlines give nothing.
 */
export function* seatClear(slabs: Travel[], fixed: Pt[][], margin: number): Generator<void, void> {
  const all = slabs.map((t) => t.poly).concat(fixed);
  const boxes = all.map(boundsOf);
  const pairs: [number, number][] = [];
  for (let i = 0; i < slabs.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x0 <= b.x1 + margin && b.x0 <= a.x1 + margin && a.y0 <= b.y1 + margin && b.y0 <= a.y1 + margin) pairs.push([i, j]);
    }
  }
  const give = (i: number, at: Set<number>) => {
    const { poly, c } = slabs[i];
    for (const k of at) {
      const d = Math.hypot(c[0] - poly[k][0], c[1] - poly[k][1]) || 1;
      poly[k] = [poly[k][0] + (c[0] - poly[k][0]) / d, poly[k][1] + (c[1] - poly[k][1]) / d];
    }
  };
  let work = 0;
  for (let pass = 0; pass < 60; pass++) {
    let dirty = false;
    for (const [i, j] of pairs) {
      if (++work % 80 === 0) yield;
      const a = crowding(all[i], all[j], margin);
      if (!a.size) continue;
      const b = j < slabs.length ? crowding(all[j], all[i], margin) : null;
      dirty = true;
      give(i, a);
      if (b) give(j, b);
    }
    if (!dirty) return;
  }
}

/**
 * Cuts the travel of the slabs back until no two come within `margin` at any share of it, then measures the room left.
 * `fixed` outlines never move. Seated slabs must already stand `margin` apart. Yields between passes.
 */
export function* fitTravel(slabs: Travel[], fixed: Pt[][], margin: number, wide: number): Generator<void, void> {
  const still: Travel[] = fixed.map((poly) => ({ poly, c: poly[0], dx: 0, dy: 0, da: 0, room: [] }));
  const all = slabs.concat(still);
  const moving = slabs.length;
  const stays = (t: Travel) => !t.dx && !t.dy && !t.da;
  // Only pairs whose whole travel can meet are looked at.
  const reachOf = (t: Travel) => {
    const b = boundsOf(t.poly);
    const e = boundsOf(outlineAt(t, 1));
    return { x0: Math.min(b.x0, e.x0), y0: Math.min(b.y0, e.y0), x1: Math.max(b.x1, e.x1), y1: Math.max(b.y1, e.y1) };
  };
  const boxes = all.map(reachOf);
  const pairs: [number, number][] = [];
  for (let i = 0; i < moving; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const m = ROOM_MAX;
      if (a.x0 <= b.x1 + m && b.x0 <= a.x1 + m && a.y0 <= b.y1 + m && b.y0 <= a.y1 + m) pairs.push([i, j]);
    }
  }
  // A shift of less than a px is not worth another pass.
  // Each outline at each share, kept until its travel changes.
  const kept: ({ poly: Pt[]; box: Box } | undefined)[][] = all.map(() => []);
  const atShare = (i: number, k: number) => {
    let v = kept[i][k];
    if (!v) {
      const poly = outlineAt(all[i], k / FIT_STEPS);
      kept[i][k] = v = { poly, box: boundsOf(poly) };
    }
    return v;
  };
  const settle = (t: Travel) => {
    if (Math.hypot(t.dx, t.dy) < 1 && Math.abs(t.da) < 0.01) t.dx = t.dy = t.da = 0;
  };
  let work = 0;
  const moved = new Uint8Array(all.length).fill(1);
  for (let pass = 0; ; pass++) {
    const next = new Uint8Array(all.length);
    let dirty = false;
    for (const [i, j] of pairs) {
      if (!moved[i] && !moved[j]) continue;
      const a = all[i];
      const b = all[j];
      if (stays(a) && stays(b)) continue;
      let close = false;
      // Two slabs that both travel also open a way between them as they go, for the shocks to use.
      const extra = stays(a) || stays(b) || pass >= PUSH_PASSES ? 0 : wide;
      for (let k = 1; k <= FIT_STEPS && !close; k++) {
        const need = margin + (extra * k) / FIT_STEPS;
        const p = atShare(i, k);
        const q = atShare(j, k);
        close = gapBetween(p.poly, q.poly, need, p.box, q.box) < need;
      }
      if (++work % 60 === 0) yield;
      if (!close) continue;
      dirty = true;
      next[i] = next[j] = 1;
      // Past the last pass the pair stops where it sits, which is always clear.
      if (pass >= PASSES) {
        a.dx = a.dy = a.da = b.dx = b.dy = b.da = 0;
        kept[i] = [];
        kept[j] = [];
        continue;
      }
      const nx = b.c[0] - a.c[0];
      const ny = b.c[1] - a.c[1];
      const l = Math.hypot(nx, ny) || 1;
      a.da *= 0.75;
      b.da *= 0.75;
      for (const [t, at, sign, other] of [[a, i, -1, b], [b, j, 1, a]] as const) {
        if (at >= moving || stays(t)) continue;
        if (pass < PUSH_PASSES) {
          // Parting is what opens the wall, so the two are first pushed apart.
          t.dx += (sign * nx * PART) / l;
          t.dy += (sign * ny * PART) / l;
        }
        // Against a slab that never moves, or when parting has not freed them, the travel is cut back.
        if (stays(other) || pass >= PUSH_PASSES) {
          t.dx *= 0.8;
          t.dy *= 0.8;
        } else {
          // A sideways slide: the two draw toward a common travel.
          t.dx += (other.dx - t.dx) * 0.12;
          t.dy += (other.dy - t.dy) * 0.12;
        }
        settle(t);
        kept[at] = [];
      }
    }
    moved.set(next);
    yield;
    if (!dirty) break;
  }
  for (const t of slabs) t.room = new Array<number>(ROOM_STEPS + 1).fill(ROOM_MAX);
  for (let k = 0; k <= ROOM_STEPS; k++) {
    const at = all.map((t) => outlineAt(t, k / ROOM_STEPS));
    for (const [i, j] of pairs) {
      const gap = gapBetween(at[i], at[j], ROOM_MAX);
      all[i].room[k] = Math.min(all[i].room[k], gap);
      if (j < moving) all[j].room[k] = Math.min(all[j].room[k], gap);
      if (++work % 90 === 0) yield;
    }
  }
}
