/*
 * Where the sorting network lies on the stage. Lanes run left to right in straight stretches, joined by routed bends,
 * and the comparators stand only on the straights. Beside a large tile the lanes funnel into its edge like a chip's
 * pins, so the ground above and below it stays clear for the words, and the steps that fall behind the tile are the
 * ones the tile does. Words beside the tile part the lanes above and below them. In the corner place the lanes fan
 * out of the small tile and take the whole stage under the words, then all of it once past them.
 *
 * `s` is the distance a value has travelled: the stage x on every straight, and on the fan out of a corner tile the
 * length still to run before the first comparators, so values that meet at a comparator arrive together.
 */

// -- Local Imports --
import { bitonic } from "./network";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { Step } from "./network";
import type { MockGeo } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** A point of a lane: travel, position, and the pitch the lane has there. */
export interface Pt {
  s: number;
  x: number;
  y: number;
  t: number;
}

/** A stretch of one lane. Two points at the same y make a straight. */
export interface Piece {
  s0: number;
  s1: number;
  flat: boolean;
  pts: Pt[];
}

export interface PlacedStep {
  // The x of each comparator, by index.
  x: Float32Array;
  // The y of each lane here, or null for a step behind the tile.
  y: Float32Array | null;
  t: Float32Array | null;
  // The width of one comparator column.
  unit: number;
  x0: number;
  x1: number;
}

/** A run of comparators a firing front sweeps from end to end. */
export interface Zone {
  x0: number;
  x1: number;
}

export interface NetLayout {
  n: number;
  steps: Step[];
  placed: PlacedStep[];
  lanes: Piece[][];
  zones: Zone[];
  s0: number;
  s1: number;
  // The distance between two waves of values.
  wave: number;
  // The pads where lanes meet the tile.
  pins: VisRect[];
  corner: boolean;
}

export type NetGeo = Pick<MockGeo, "tile" | "hush" | "floor">;

interface Rows {
  y: Float32Array;
  t: Float32Array;
}

// The narrowest comparator column that still reads as separate bars, in css px.
const MIN_UNIT = 7.5;
/** The distance between two waves, as a share of the stage's width. */
export const WAVE_SHARE = 0.17;
const STEP_GAP = 1;
const MERGE_GAP = 1.8;

/** Lanes stacked from y0 to y1, fine at the top and up to `heavy` times as wide at the foot. */
export function rows(n: number, y0: number, y1: number, heavy: number): Rows {
  const w = Float32Array.from({ length: n }, (_, i) => 1 + (heavy - 1) * (i / Math.max(1, n - 1)) ** 1.35);
  const k = (y1 - y0) / w.reduce((a, b) => a + b, 0);
  const y = new Float32Array(n);
  const t = new Float32Array(n);
  let at = y0;
  for (let i = 0; i < n; i++) {
    t[i] = w[i] * k;
    y[i] = at + t[i] / 2;
    at += t[i];
  }
  return { y, t };
}

/** Two stacks as one: the upper half of the lanes in one band, the lower half in another. */
function parted(n: number, a: [number, number], b: [number, number]): Rows {
  const up = rows(n / 2, a[0], a[1], 1.5);
  const lo = rows(n / 2, b[0], b[1], 1.7);
  return { y: Float32Array.of(...up.y, ...lo.y), t: Float32Array.of(...up.t, ...lo.t) };
}

const span = (steps: readonly Step[]) =>
  steps.reduce((w, s, i) => w + s.cols + (i === 0 ? 0 : steps[i - 1].merge === s.merge ? STEP_GAP : MERGE_GAP), 0);

export function layoutNet(w: number, h: number, geo: NetGeo): NetLayout {
  const floor = (geo.floor ?? h * 0.9) - 16;
  const top = 16;
  const [tx, ty, tw, th] = geo.tile;
  const words = geo.hush.filter((r) => r[2] > 2 && r[3] > 2);
  const corner = tw < Math.min(w, h) * 0.3;
  // The last thing the lanes have to pass under in the corner place: the tile and the words beside it.
  const foot = Math.max(ty + th, ...words.filter((r) => r[1] < ty + th + 40).map((r) => r[1] + r[3]));
  const n = floor - (corner ? foot + 22 : top) >= 32 * 8 ? 32 : 16;
  const steps = bitonic(n);
  const placed: PlacedStep[] = steps.map((s) => ({ x: new Float32Array(s.comps.length), y: null, t: null, unit: 0, x0: 0, x1: 0 }));
  const lanes: Piece[][] = Array.from({ length: n }, () => []);
  const zones: Zone[] = [];
  const pins: VisRect[] = [];

  /** Steps from..to stood evenly between x0 and x1, on `r`, or unseen behind the tile when it is null. */
  const stand = (from: number, to: number, x0: number, x1: number, r: Rows | null) => {
    if (to <= from) return;
    const list = steps.slice(from, to);
    const unit = Math.min((x1 - x0) / span(list), 34);
    let at = x0 + ((x1 - x0) - unit * span(list)) / 2;
    const z0 = at;
    list.forEach((s, i) => {
      const p = placed[from + i];
      if (i > 0) at += unit * (list[i - 1].merge === s.merge ? STEP_GAP : MERGE_GAP);
      s.comps.forEach((c, k) => (p.x[k] = at + (c.col + 0.5) * unit));
      p.y = r && r.y;
      p.t = r && r.t;
      p.unit = unit;
      p.x0 = at;
      at += s.cols * unit;
      p.x1 = at;
    });
    if (r) zones.push({ x0: z0, x1: at });
  };
  const straight = (r: Rows, x0: number, x1: number) => {
    if (x1 <= x0) return;
    for (let i = 0; i < n; i++) {
      const pt = (x: number): Pt => ({ s: x, x, y: r.y[i], t: r.t[i] });
      lanes[i].push({ s0: x0, s1: x1, flat: true, pts: [pt(x0), pt(x1)] });
    }
  };
  /** Routes every lane from one stack to another on parallel diagonals, kept at the wider stack's end. */
  const bend = (a: Rows, b: Rows, x0: number, x1: number) => {
    // Each end keeps a level stub, so a bar turns with a clean mitre.
    if (x1 - x0 < 4) return;
    const stub = Math.min(7, (x1 - x0) / 6);
    const room = x1 - x0 - stub * 2;
    let most = 1;
    for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(a.y[i] - b.y[i]));
    const slope = Math.max(1, most / room);
    // Parallel diagonals stand closer than the lanes they leave, by the cosine of their slope.
    const cos = 1 / Math.hypot(1, slope);
    const start = a.y[n - 1] - a.y[0] > b.y[n - 1] - b.y[0];
    for (let i = 0; i < n; i++) {
      const run = Math.abs(a.y[i] - b.y[i]) / slope;
      const p = start ? x0 + stub : x1 - stub - run;
      const q = start ? p + run : x1 - stub;
      const diag = (start ? a.t[i] : b.t[i]) * cos;
      const slim = run > 2 ? diag : 99;
      const at = (x: number, y: number, t: number): Pt => ({ s: x, x, y, t });
      const pts = [at(x0, a.y[i], a.t[i])];
      // A bar swells to its lane's width just outside the turn, not along the whole way to the end.
      if (p - x0 > 16) pts.push(at(p - 9, a.y[i], a.t[i]));
      pts.push(at(p, a.y[i], Math.min(a.t[i], slim)));
      if (run > 0.5) pts.push(at(q, b.y[i], Math.min(b.t[i], slim)));
      if (x1 - q > 16) pts.push(at(q + 9, b.y[i], b.t[i]));
      pts.push(at(x1, b.y[i], b.t[i]));
      lanes[i].push({ s0: x0, s1: x1, flat: run < 0.01, pts });
    }
  };
  const done = (s0: number): NetLayout => ({ n, steps, placed, lanes, zones, s0, s1: w, wave: w * WAVE_SHARE, pins, corner });

  if (corner) {
    // The last merge is the widest, so it gets the ground past the words, at the full height of the stage.
    const right = Math.max(tx + tw, ...words.map((r) => r[0] + r[2]));
    const x0 = tx + tw + 14;
    const last = steps.findIndex((s) => s.cols === n / 2);
    const low = rows(n, foot + 22, floor, 2.6);
    const full = rows(n, top, floor, 3.6);
    const cut = clamp(Math.max(right + 26, x0 + (w - x0) * 0.4), x0 + 80, w * 0.72);
    const wide = clamp((low.y[0] - full.y[0]) / 1.3, 40, w * 0.12);

    const pitch = (tw - 14) / (n - 1);
    const edge = ty + th;
    for (let i = 0; i < n; i++) {
      const px = tx + tw - 7 - i * pitch;
      const y = low.y[i];
      const want = px - (tx + tw - 7 + (16 - (tx + tw - 7)) * (i / (n - 1)));
      const dx = clamp(want, 0, y - edge - 20);
      const xs = px - dx;
      const drop = Math.max(2.4, (tw + tx - 23) / (n - 1));
      const c = Math.min(9, (y - edge - 10 - dx) / 2);
      const path: [number, number, number][] = [
        [px, edge, pitch],
        [px, edge + 9, pitch],
        [xs, edge + 9 + dx, drop],
        [xs, y - c, drop],
        [xs + c, y, low.t[i]],
        [x0, y, low.t[i]],
      ];
      let s = x0;
      const pts: Pt[] = [];
      for (let k = path.length - 1; k >= 0; k--) {
        if (k < path.length - 1) s -= Math.hypot(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]);
        if (pts.length && pts[0].s - s < 0.01) continue;
        pts.unshift({ s, x: path[k][0], y: path[k][1], t: path[k][2] });
      }
      lanes[i].push({ s0: pts[0].s, s1: x0, flat: false, pts });
      pins.push([px - pitch * 0.3, edge - 1, pitch * 0.6, 6]);
    }
    straight(low, x0, cut);
    bend(low, full, cut, cut + wide);
    straight(full, cut + wide, w);
    stand(0, last, x0 + 6, cut - 6, low);
    stand(last, steps.length, cut + wide + 6, w - clamp(w * 0.075, 30, 130), full);
    return done(Math.min(...lanes.map((l) => l[0].s0)));
  }

  const rim = 9;
  const pin = rows(n, ty + rim, ty + th - rim, 1);
  const wide = rows(n, top, floor, 3.8);
  const beside = words.filter((r) => r[0] >= tx + tw * 0.8);
  const under = words.filter((r) => !beside.includes(r));
  const inner = Math.min(tx, ...under.map((r) => r[0])) - 8;
  const outer = Math.max(tx + tw, ...under.map((r) => r[0] + r[2])) + 8;
  const reach = Math.max(ty - top, floor - ty - th, 40);

  // Left of the tile: as many whole merges as the room takes.
  const lb = clamp(inner - Math.min(reach / 1.2, inner * 0.42), 0, inner);
  let from = 0;
  while (from < steps.length && steps[from].merge < 3) {
    let to = from;
    while (to < steps.length && steps[to].merge === steps[from].merge) to++;
    if ((lb - 14) / span(steps.slice(0, to)) < MIN_UNIT) break;
    from = to;
  }
  straight(wide, 0, lb);
  bend(wide, pin, lb, inner);
  straight(pin, inner, tx + 6);
  stand(0, from, 12, lb - 2, wide);

  // The first step at the far side: the furthest back whose bars still have room. Past the last fold the halves are
  // free of each other, which is where words may part them.
  const lastFold = steps.length - Math.log2(n);
  const settle = (room: number, first: number) => {
    let to = first;
    while (to < steps.length && room / span(steps.slice(to)) < MIN_UNIT) to++;
    return to;
  };
  let back: number;
  if (beside.length > 0) {
    const y0 = Math.min(...beside.map((r) => r[1])) - 20;
    const y1 = Math.max(...beside.map((r) => r[1] + r[3])) + 20;
    const x0 = Math.min(...beside.map((r) => r[0])) - 14;
    const x1 = Math.max(...beside.map((r) => r[0] + r[2])) + 14;
    const split = parted(n, [top, Math.max(top + 60, y0)], [Math.min(floor - 60, y1), floor]);
    const tail = w - x1 > 100;
    back = settle((tail ? x1 : w - 20) - x0, lastFold + 1);
    straight(pin, tx + tw - 6, tx + tw + 8);
    bend(pin, split, tx + tw + 8, x0);
    straight(split, x0, tail ? x1 : w);
    stand(back, steps.length, x0 + 6, tail ? x1 - 4 : w - 20, split);
    if (tail) {
      const xe = x1 + Math.min((w - x1) * 0.72, y1 - y0);
      bend(split, wide, x1, xe);
      straight(wide, xe, w);
    }
  } else {
    const room = w - outer;
    const rb = clamp(outer + Math.min(reach / 1.2, room * 0.36), outer, w);
    // The network's last lanes run bare to the edge: that is where the sorted colours show.
    const end = w - clamp((w - rb) * 0.2, 24, 120);
    back = settle(end - rb - 2, lastFold);
    straight(pin, tx + tw - 6, outer);
    bend(pin, wide, outer, rb);
    straight(wide, rb, w);
    stand(back, steps.length, rb + 2, end, wide);
  }
  stand(from, back, tx + 12, tx + tw - 12, null);
  for (let i = 0; i < n; i++) {
    const t = pin.t[i] * 0.5;
    pins.push([tx - 7, pin.y[i] - t / 2, 9, t], [tx + tw - 2, pin.y[i] - t / 2, 9, t]);
  }
  return done(0);
}
