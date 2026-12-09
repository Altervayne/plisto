/*
 * Where the Rattrapante's dial lies: the working parts the hands keep off, the sunk sector the hands sweep, and the
 * counters in the free space. Pure, in CSS pixels with a top-left origin.
 *
 * A ray is cast from the arbor at every angle and stopped at the words, the stage outside the mask, the controls,
 * the corner tile, the floor and the stage edge; the sector is the radius and arc with the most swept face. The
 * cover is never a working part: it sits on the arbor, so a ray cast against it would stop at once.
 */

// -- Local Imports --
import { TAU, clampTo, dir, distToRect, grow } from "./shapes";

// -- Type Imports --
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

export type CounterKind = "count" | "tick" | "foud" | "power";

/** A sunk counter: its centre and radius, and the totaliser's drum window. */
export interface Counter {
  x: number;
  y: number;
  r: number;
  kind: CounterKind;
  win: VisRect | null;
}

/** The rect the hands frame on, with the radius that clears its rounded corners. */
export interface CoverBox {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  side: number;
  half: number;
}

export interface DialLayout {
  // The arbor.
  cx: number;
  cy: number;
  cv: CoverBox;
  // The counters' scale, and the dial's.
  s: number;
  k: number;
  R: number;
  // The sector, as clock angles, and the scale's zero and span inside it.
  a0: number;
  a1: number;
  z0: number;
  z1: number;
  span: number;
  subs: Counter[];
  // Whether the arbor is in view (the corner place), and where the hands start from it.
  open: boolean;
  r0: number;
  // The banking pins' radius and the zero pin's angle.
  pinR: number;
  pinZ: number;
}

/** What the layout reads from the stage. */
export interface DialRoom {
  W: number;
  H: number;
  cover: VisRect;
  radius: number;
  corner: boolean;
  // The working parts, each grown by its margin.
  parts: VisRect[];
  // The y the sector and the counters stay above.
  floor: number;
}

// The widest arc the hands may sweep.
const MAX_SPAN = 2.3;
// Rays per turn.
const RAYS = 720;
const COUNTER_KINDS: CounterKind[] = ["count", "tick", "foud", "power"];

/** The hush rect nearest the cover rect's centre: the title block. */
export function titleBlock(rects: StageRects): VisRect | null {
  const cx = rects.cover[0] + rects.cover[2] / 2;
  const cy = rects.cover[1] + rects.cover[3] / 2;
  let best: VisRect | null = null;
  let bestD = Infinity;
  for (const r of rects.hush) {
    const d = Math.hypot(r[0] + r[2] / 2 - cx, r[1] + r[3] / 2 - cy);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/**
 * The room the dial has: the words grown 22 px, other text in the Player (the source label) 30 px, the stage outside
 * the mask (the queue) 30 px, the seek bar and transport 30 px, the other controls 16 px, the corner tile 22 px, and
 * a floor 22 px above the seek bar. A faded control stays a working part.
 */
export function dialRoom(rects: StageRects, mask: VisRect | null, floor: number | null, ambient: boolean): DialRoom {
  const W = rects.width;
  const H = rects.height;
  const corner = rects.place === "corner";
  const parts: VisRect[] = [];
  const title = titleBlock(rects);
  for (const r of rects.hush) {
    if (r[2] <= 4 || r[3] <= 4) continue;
    parts.push(grow(r, !ambient && r !== title ? 30 : 22));
  }
  if (mask) {
    const [mx, my, mw, mh] = mask;
    const strips: VisRect[] = [
      [0, 0, mx, H],
      [mx + mw, 0, W - mx - mw, H],
      [mx, 0, mw, my],
      [mx, my + mh, mw, H - my - mh],
    ];
    for (const r of strips) if (r[2] > 1 && r[3] > 1) parts.push(grow(r, 30));
  }
  for (const c of rects.controls) parts.push(grow(c.rect, c.role === "seek" || c.role === "transport" ? 30 : 16));
  if (corner && rects.tile) parts.push(grow(rects.tile, 22));
  return { W, H, cover: rects.cover, radius: rects.radius, corner, parts, floor: floor == null ? H : floor - 22 };
}

/** Distance along a ray to a rect, Infinity when it misses. */
export function rayRect(ox: number, oy: number, dx: number, dy: number, r: VisRect) {
  let t0 = 0;
  let t1 = Infinity;
  const axes: [number, number, number, number][] = [
    [ox, dx, r[0], r[0] + r[2]],
    [oy, dy, r[1], r[1] + r[3]],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
      continue;
    }
    const a = (lo - o) / d;
    const b = (hi - o) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1 ? t0 : Infinity;
}

interface Sector {
  R: number;
  a0: number;
  a1: number;
  score: number;
  px: number;
  py: number;
}

/**
 * The best sector for hands turning on (px, py): the radius and arc with the most swept face beyond what hides
 * the arbor. A wide arc is cut down toward the wanted direction, and arcs that open that way score higher.
 */
function sectorAt(room: DialRoom, px: number, py: number, edge: number, hide: number, rMin: number, rMax: number, want: number, pull: boolean) {
  const { W, H, parts, floor } = room;
  // How far each ray runs before a working part, the floor or the edge of the stage.
  const reach = new Float32Array(RAYS);
  for (let i = 0; i < RAYS; i++) {
    const [dx, dy] = dir((i / RAYS) * TAU);
    let d = Math.min(
      dx > 1e-9 ? (W - edge - px) / dx : dx < -1e-9 ? (edge - px) / dx : Infinity,
      dy > 1e-9 ? (Math.min(H - edge, floor) - py) / dy : dy < -1e-9 ? (edge - py) / dy : Infinity,
    );
    for (const r of parts) d = Math.min(d, rayRect(px, py, dx, dy, r));
    reach[i] = d;
  }
  let best: Sector | null = null;
  for (let R = rMax; R >= rMin; R -= 3) {
    const runs: [number, number][] = [];
    let all = true;
    for (let i = 0; i < RAYS; i++) {
      if (reach[i] < R) {
        all = false;
        break;
      }
    }
    if (all) runs.push([want - Math.PI, want + Math.PI]);
    else {
      for (let s0 = 0; s0 < RAYS; s0++) {
        if (reach[s0] < R || reach[(s0 - 1 + RAYS) % RAYS] >= R) continue;
        let len = 0;
        while (len < RAYS && reach[(s0 + len) % RAYS] >= R) len++;
        let a0 = (s0 / RAYS) * TAU;
        let a1 = ((s0 + len - 1) / RAYS) * TAU;
        // Bring the run round to the wanted direction so the cut below can centre on it.
        while ((a0 + a1) / 2 < want - Math.PI) {
          a0 += TAU;
          a1 += TAU;
        }
        while ((a0 + a1) / 2 > want + Math.PI) {
          a0 -= TAU;
          a1 -= TAU;
        }
        runs.push([a0, a1]);
      }
    }
    for (const run of runs) {
      let [a0, a1] = run;
      if (a1 - a0 < 1.0) continue;
      if (a1 - a0 > MAX_SPAN) {
        const mid = clampTo(want, a0 + MAX_SPAN / 2, a1 - MAX_SPAN / 2);
        a0 = mid - MAX_SPAN / 2;
        a1 = mid + MAX_SPAN / 2;
      }
      const toward = Math.cos((a0 + a1) / 2 - want);
      const score = (R - hide) * (a1 - a0) * (pull ? Math.pow(Math.max(0, toward), 3) : 1 + 0.12 * toward);
      if (!best || score > best.score) best = { R, a0, a1, score, px, py };
    }
  }
  return best;
}

/** The distance from a point to the sector's face: negative inside it. */
export function sectorDistance(cx: number, cy: number, R: number, a0: number, a1: number, px: number, py: number) {
  const seg = (a: number) => {
    const [dx, dy] = dir(a);
    const t = clampTo((px - cx) * dx + (py - cy) * dy, 0, R);
    return Math.hypot(px - cx - dx * t, py - cy - dy * t);
  };
  const r = Math.hypot(px - cx, py - cy);
  let a = Math.atan2(px - cx, -(py - cy));
  while (a < a0) a += TAU;
  while (a - TAU >= a0) a -= TAU;
  if (a <= a1) return r - R;
  return Math.min(seg(a0), seg(a1));
}

/** The stage edge margin for a stage of W x H. */
export const edgeOf = (W: number, H: number) => Math.round(Math.min(W, H) * 0.024);

/** The rect that hides the arbor's middle, which the counters keep off: the cover, or the hub in the corner place. */
export function hubRect(L: DialLayout): VisRect {
  const { cx, cy, k, cv } = L;
  return L.open ? [cx - 40 * k, cy - 40 * k, 80 * k, 80 * k] : [cv.x - 6, cv.y - 6, cv.w + 12, cv.h + 12];
}

/** Lays out the dial: the sector, the scale inside it, the banking pins and the counters. */
export function layoutDial(room: DialRoom): DialLayout {
  const { W, H, corner } = room;
  const [x, y, w, h] = room.cover;
  const side = Math.min(w, h);
  const rad = Math.min(room.radius || 0, side / 2);
  const cv: CoverBox = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, side, half: Math.SQRT2 * (side / 2 - rad) + rad };
  const edge = edgeOf(W, H);
  const LEFT = Math.PI * 1.5;

  let best: Sector | null = null;
  if (!corner) {
    best = sectorAt(room, cv.cx, cv.cy, edge, side / 2, cv.half + 46, side * 1.06, LEFT, false);
    // A cover too small for a sector of its own size, such as a corner-sized tile, reaches further out instead.
    best ??= sectorAt(room, cv.cx, cv.cy, edge, side / 2, cv.half + 46, (cv.half + 46) * 1.6, LEFT, false);
  } else {
    // With the arbor in view the hands turn on one side of the anchor and the sector opens across it. Opening
    // upward from the foot wins a near tie.
    const o = side * 0.42;
    const tries: [number, number, number, number][] = [
      [0, o, 0, 1.3],
      [0, -o, Math.PI, 1],
      [-o, 0, Math.PI / 2, 1],
      [o, 0, LEFT, 1],
    ];
    for (const [dx, dy, want, bias] of tries) {
      const q = sectorAt(room, cv.cx + dx, cv.cy + dy, edge, 0, side * 0.6, side * 1.15, want, true);
      if (q && (!best || q.score * bias > best.score)) {
        best = q;
        best.score = q.score * bias;
      }
    }
  }
  if (!best) best = { R: cv.half + 46, a0: 3.6, a1: 5.8, px: cv.cx, py: cv.cy, score: 0 };
  const cx = best.px;
  const cy = best.py;
  const R = best.R;
  const k = R / 400;
  const pad = 0.085;
  const z0 = best.a0 + pad;
  const z1 = best.a1 - pad;
  const { a0, a1 } = best;
  const s = clampTo(side / 400, 0.7, 1.2);
  const pinR = R - 70 * k;
  const L: DialLayout = {
    cx,
    cy,
    cv,
    s,
    k,
    R,
    a0,
    a1,
    z0,
    z1,
    span: z1 - z0,
    subs: [],
    open: corner,
    r0: corner ? -34 * k : side * 0.3,
    pinR,
    pinZ: z0 - (6 * k) / pinR,
  };
  L.subs = placeCounters(room, L, edge);
  return L;
}

/** The counters: the free spots with the most room, clear of the working parts, the cover and the sector. */
function placeCounters(room: DialRoom, L: DialLayout, edge: number): Counter[] {
  const { W, H, floor } = room;
  const { cx, cy, R, a0, a1, s } = L;
  const occupied = room.parts.concat([hubRect(L)]);
  const bottom = Math.min(H - edge, floor);
  const dSector = (px: number, py: number) => sectorDistance(cx, cy, R, a0, a1, px, py);
  const subs: Counter[] = [];
  for (let n = 0; n < 4; n++) {
    let top: { x: number; y: number; d: number } | null = null;
    for (let py = 30; py < H - 30; py += 10) {
      for (let px = 30; px < W - 30; px += 10) {
        let d = Math.min(px - edge, W - px - edge, py - edge, bottom - py, dSector(px, py) - 14 * s);
        for (const q of occupied) d = Math.min(d, distToRect(px, py, q));
        for (const q of subs) d = Math.min(d, Math.hypot(px - q.x, py - q.y) - q.r - 22 * s);
        if (!top || d > top.d) top = { x: px, y: py, d };
      }
    }
    if (!top || top.d < 66 * s) break;
    subs.push({ x: top.x, y: top.y, r: Math.min(top.d - 4 * s, 98 * s), kind: "count", win: null });
  }
  // Counters that nearly share a row or a column are squared up and given one size.
  const roomAt = (q: Counter, px: number, py: number) => {
    let d = Math.min(px - edge, W - px - edge, py - edge, bottom - py, dSector(px, py) - 14 * s);
    for (const o of occupied) d = Math.min(d, distToRect(px, py, o));
    for (const o of subs) if (o !== q) d = Math.min(d, Math.hypot(px - o.x, py - o.y) - o.r - 14 * s);
    return d;
  };
  for (let i = 0; i < subs.length; i++) {
    for (let j = i + 1; j < subs.length; j++) {
      const a = subs[i];
      const b = subs[j];
      const r = Math.min(a.r, b.r);
      for (const ax of ["y", "x"] as const) {
        if (Math.abs(a[ax] - b[ax]) > r * 0.8 || a[ax] === b[ax]) continue;
        const m = (a[ax] + b[ax]) / 2;
        const pa = { x: a.x, y: a.y };
        const pb = { x: b.x, y: b.y };
        pa[ax] = m;
        pb[ax] = m;
        const fit = Math.min(r, roomAt(a, pa.x, pa.y), roomAt(b, pb.x, pb.y));
        if (fit >= r * 0.85) {
          a[ax] = m;
          b[ax] = m;
          a.r = b.r = fit;
        }
      }
    }
  }
  // Three in one row or column: the middle one goes halfway between the outer two.
  for (const [ax, bx] of [
    ["x", "y"],
    ["y", "x"],
  ] as const) {
    const line = subs.filter((q) => q[ax] === subs[0][ax]).sort((p, q) => p[bx] - q[bx]);
    if (line.length !== 3) continue;
    const m = { x: line[1].x, y: line[1].y };
    m[bx] = (line[0][bx] + line[2][bx]) / 2;
    if (roomAt(line[1], m.x, m.y) >= line[1].r) line[1][bx] = m[bx];
  }
  // Largest first: the totaliser needs room for its drums.
  subs.sort((p, q) => q.r - p.r);
  subs.forEach((q, i) => {
    q.kind = COUNTER_KINDS[i];
    if (q.kind === "count") {
      const ww = q.r * 0.66;
      const wh = q.r * 0.27;
      q.win = [q.x - ww / 2, q.y + q.r * 0.3, ww, wh];
    }
  });
  return subs;
}
