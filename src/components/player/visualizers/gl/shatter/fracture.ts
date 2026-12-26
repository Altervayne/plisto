/*
 * The fracture of the wall Shatter's panel is cast in, framework-free and in css px. The panel's own saw cuts run on
 * past its rim as cracks; a main fracture crosses each opening; the slabs left are cracked again across their long
 * side until they are small enough for where they lie. A crack runs straight, kinks where it meets a stone, and stops
 * at the first crack it reaches, so every slab is a closed polygon and shares its broken edge with its neighbour.
 *
 * No crack enters a `keep` rect, so the words and the controls always lie on whole slabs.
 */

// -- Local Imports --
import { cutPanel, inside } from "./blow";
import { clamp, dRect, freeRect, grow, meets } from "../shared/concrete";

// -- Type Imports --
import type { Pt } from "./blow";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** An opening in the wall: its centre, the direction its fracture runs, its half length along it and across it. */
export interface Hub {
  x: number;
  y: number;
  ax: number;
  ay: number;
  long: number;
  wide: number;
}

export interface FracturePlan {
  w: number;
  h: number;
  // The size factor of the stage, 1 at 1000 x 680.
  s: number;
  tile: VisRect;
  // The panel's recess, which no slab covers.
  hole: VisRect;
  keep: VisRect[];
  hubs: Hub[];
}

interface Hit {
  t: number;
  i: number;
  p: Pt;
}

export function polyArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const v = poly[(i + 1) % poly.length];
    s += poly[i][0] * v[1] - v[0] * poly[i][1];
  }
  return Math.abs(s) / 2;
}

/** The centre of mass of a polygon. */
export function centroid(poly: Pt[]): Pt {
  let a = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i];
    const v = poly[(i + 1) % poly.length];
    const k = u[0] * v[1] - v[0] * u[1];
    a += k;
    x += (u[0] + v[0]) * k;
    y += (u[1] + v[1]) * k;
  }
  return Math.abs(a) < 1e-6 ? poly[0] : [x / (3 * a), y / (3 * a)];
}

/** The box of a polygon as x, y, w, h. */
export function boxOf(poly: Pt[]): VisRect {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (const [x, y] of poly) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

/** How far (x, y) lies from an opening: 0 at its centre, 1 on the ellipse of its half length and width. */
export function hubDist(h: Hub, x: number, y: number): number {
  const dx = x - h.x;
  const dy = y - h.y;
  return Math.hypot((dx * h.ax + dy * h.ay) / h.long, (-dx * h.ay + dy * h.ax) / h.wide);
}

/** The first crossing of the ray from p along d with the outline. */
function rayHit(poly: Pt[], p: Pt, d: Pt): Hit | null {
  let best: Hit | null = null;
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i];
    const v = poly[(i + 1) % poly.length];
    const ex = v[0] - u[0];
    const ey = v[1] - u[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((u[0] - p[0]) * ey - (u[1] - p[1]) * ex) / den;
    const k = ((u[0] - p[0]) * d[1] - (u[1] - p[1]) * d[0]) / den;
    if (t > 1e-3 && k >= 0 && k <= 1 && (!best || t < best.t)) best = { t, i, p: [p[0] + d[0] * t, p[1] + d[1] * t] };
  }
  return best;
}

function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0;
}

/** A crack from a to b: straight runs of uneven length between kinks, their edges broken grain by grain. */
export function crackLine(a: Pt, b: Pt, s: number, r: () => number, amp = 1): Pt[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const knots: Pt[] = [a];
  let side = r() > 0.5 ? 1 : -1;
  for (let q = (22 + 60 * r()) * s; q < len - 14 * s; q += (24 + 66 * r()) * s) {
    // The wander dies out at both ends, so a crack leaves the cut it starts from in line with it.
    const fade = Math.min(1, q / (70 * s), (len - q) / (50 * s));
    const off = side * (3 + 10 * r()) * s * fade * amp;
    knots.push([a[0] + (dx * q) / len + nx * off, a[1] + (dy * q) / len + ny * off]);
    if (r() < 0.72) side = -side;
  }
  knots.push(b);
  const out: Pt[] = [a];
  for (let i = 1; i < knots.length; i++) {
    const u = knots[i - 1];
    const v = knots[i];
    const l = Math.hypot(v[0] - u[0], v[1] - u[1]);
    const n = Math.max(1, Math.round(l / ((7 + 5 * r()) * s)));
    for (let j = 1; j < n; j++) {
      const k = (j + (r() - 0.5) * 0.5) / n;
      const o = (r() - 0.5) * 3.2 * s * amp;
      out.push([u[0] + (v[0] - u[0]) * k + nx * o, u[1] + (v[1] - u[1]) * k + ny * o]);
    }
    out.push(v);
  }
  return out;
}

/** Cracks one slab through p, ahead along `fwd` and behind along `back`. Null when the crack is not clear to run. */
function crackSlab(poly: Pt[], p: Pt, fwd: Pt, back: Pt, plan: FracturePlan, r: () => number, least: number): [Pt[], Pt[]] | null {
  const B = rayHit(poly, p, fwd);
  const A = rayHit(poly, p, back);
  if (!A || !B || A.i === B.i) return null;
  for (const amp of [1, 0.5, 0.15]) {
    const path = crackLine(p, A.p, plan.s, r, amp).reverse().concat(crackLine(p, B.p, plan.s, r, amp).slice(1));
    if (path.some((q) => plan.keep.some((k) => dRect(q[0], q[1], k) < 1))) continue;
    let clear = true;
    for (let i = 0; clear && i + 1 < path.length; i++) {
      for (let j = 0; clear && j < poly.length; j++) {
        if ((i === 0 && j === A.i) || (i === path.length - 2 && j === B.i)) continue;
        clear = !crosses(path[i], path[i + 1], poly[j], poly[(j + 1) % poly.length]);
      }
    }
    if (!clear) continue;
    const n = poly.length;
    const one = path.slice();
    for (let j = (B.i + 1) % n; j !== (A.i + 1) % n; j = (j + 1) % n) one.push(poly[j]);
    const two = path.slice().reverse();
    for (let j = (A.i + 1) % n; j !== (B.i + 1) % n; j = (j + 1) % n) two.push(poly[j]);
    if (Math.min(polyArea(one), polyArea(two)) < least) return null;
    return [one, two];
  }
  return null;
}

/** Where the panel's saw cuts reach its rim, with the way each one runs out of it. */
export function cutExits(tile: VisRect): { p: Pt; d: Pt }[] {
  const seen = new Map<string, { p: Pt; d: Pt }>();
  const rim = (v: number) => v < 1e-6 || v > 1 - 1e-6;
  const corner = (q: Pt) => rim(q[0]) && rim(q[1]);
  for (const piece of cutPanel()) {
    const n = piece.poly.length;
    for (let i = 0; i < n; i++) {
      const q = piece.poly[i];
      if (corner(q) || !(rim(q[0]) || rim(q[1]))) continue;
      const key = `${q[0].toFixed(4)},${q[1].toFixed(4)}`;
      if (seen.has(key)) continue;
      // The neighbour off the rim is the inner end of the cut.
      const from = [piece.poly[(i + 1) % n], piece.poly[(i + n - 1) % n]].find((v) => !((rim(v[0]) && v[0] === q[0]) || (rim(v[1]) && v[1] === q[1])));
      if (!from) continue;
      const dx = (q[0] - from[0]) * tile[2];
      const dy = (q[1] - from[1]) * tile[3];
      const l = Math.hypot(dx, dy) || 1;
      seen.set(key, { p: [tile[0] + q[0] * tile[2], tile[1] + q[1] * tile[3]], d: [dx / l, dy / l] });
    }
  }
  return [...seen.values()];
}

const turned = (d: Pt, a: number): Pt => [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];

/** The openings of a stage: the widest free areas beside the panel, words and controls, the largest first. */
export function planHubs(w: number, h: number, tile: VisRect, keep: VisRect[], corner: boolean): Hub[] {
  const blocked = keep.concat([grow(tile, 6)]);
  const hubs: Hub[] = [];
  for (let k = 0; k < (corner ? 1 : 3); k++) {
    const q = freeRect([0, 0, w, h], blocked, (a, b) => (Math.min(a, b) < 110 ? 0 : a * b));
    if (!q) break;
    blocked.push(q);
    const lean = k % 2 ? -1 : 1;
    const l = Math.hypot(q[2], q[3]);
    const short = Math.min(q[2], q[3]);
    // The second opening sits lower than the first, so the two never mirror each other across the panel.
    const y = q[1] + q[3] * (corner ? 0.52 : k ? 0.66 : 0.4);
    hubs.push({ x: q[0] + q[2] * (corner ? 0.56 : 0.5), y, ax: q[2] / l, ay: (lean * q[3]) / l, long: Math.max(q[2], q[3]) * (corner ? 0.5 : 0.46), wide: short * (corner ? 0.44 : 0.5) });
  }
  return hubs;
}

/** The panel's recess: its rim, stopping short of any words that stand against it. */
export function recessOf(tile: VisRect, keep: VisRect[]): VisRect {
  let [x0, y0, x1, y1] = [tile[0] - 9, tile[1] - 9, tile[0] + tile[2] + 9, tile[1] + tile[3] + 9];
  for (const [x, y, w, h] of keep) {
    const across = y < tile[1] + tile[3] && y + h > tile[1];
    const down = x < tile[0] + tile[2] && x + w > tile[0];
    if (across && x >= tile[0] + tile[2]) x1 = Math.min(x1, x - 3);
    if (across && x + w <= tile[0]) x0 = Math.max(x0, x + w + 3);
    if (down && y >= tile[1] + tile[3]) y1 = Math.min(y1, y - 3);
    if (down && y + h <= tile[1]) y0 = Math.max(y0, y + h + 3);
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

/** The wall round the recess, parted by a crack that runs from each of its corners to the edge of the casting. */
function ring(plan: FracturePlan, m: number, r: () => number): Pt[][] {
  const { w, h, s, hole } = plan;
  const [hx, hy, hw, hh] = hole;
  const corners: Pt[] = [[hx, hy], [hx + hw, hy], [hx + hw, hy + hh], [hx, hy + hh]];
  const outer: Pt[] = [[-m, -m], [w + m, -m], [w + m, h + m], [-m, h + m]];
  const rim = (p: Pt, d: Pt): { e: number; p: Pt } => {
    const hit = rayHit(outer, p, d);
    return hit ? { e: hit.i, p: hit.p } : { e: 0, p: outer[0] };
  };
  const cracks = corners.map((p, i) => {
    const out = -3 * (Math.PI / 4) + (i * Math.PI) / 2;
    let line: Pt[] = [];
    let edge = i;
    for (const lean of [0.12, -0.12, 0.4, -0.4, 0.66, -0.66, 0.785, -0.785]) {
      const a = out + lean;
      const end = rim(p, [Math.cos(a), Math.sin(a)]);
      line = crackLine(p, end.p, s, r, Math.abs(lean) > 0.7 ? 0.15 : 0.7);
      edge = end.e;
      if (line.every((q) => plan.keep.every((k) => dRect(q[0], q[1], k) >= 1))) break;
    }
    return { line, edge };
  });
  return cracks.map((c, i) => {
    const next = cracks[(i + 1) % 4];
    const poly = c.line.slice();
    // Round the casting's edge, through the corners between the two cracks.
    for (let e = c.edge; e !== next.edge; e = (e + 1) % 4) poly.push(outer[(e + 1) % 4]);
    return poly.concat(next.line.slice().reverse());
  });
}

/** Breaks the wall round the recess into slabs, which cover it once. Yields between cracks. */
export function* fractureSteps(plan: FracturePlan, r: () => number): Generator<void, Pt[][]> {
  const { s } = plan;
  // The outer slabs run past the stage, so a slab that shifts never uncovers its edge.
  const m = 60 * s;
  let slabs = ring(plan, m, r);
  const run = (p: Pt, fwd: Pt, back: Pt, least: number): boolean => {
    const k = slabs.findIndex((q) => inside(q, p[0], p[1]));
    if (k < 0) return false;
    const two = crackSlab(slabs[k], p, fwd, back, plan, r, least);
    if (two) slabs = slabs.filter((_, i) => i !== k).concat(two);
    return !!two;
  };
  const least = 1500 * s * s;
  // A crack along the side of the words and the controls that faces an opening parts their slab from the rest.
  for (const k of plan.keep) {
    if (k[2] < 90 * s && k[3] < 90 * s) continue;
    const kx = k[0] + k[2] / 2;
    const ky = k[1] + k[3] / 2;
    const g = plan.hubs.slice().sort((a, b) => Math.hypot(a.x - kx, a.y - ky) - Math.hypot(b.x - kx, b.y - ky))[0];
    if (!g) continue;
    const gapX = Math.max(k[0] - g.x, g.x - k[0] - k[2]);
    const gapY = Math.max(k[1] - g.y, g.y - k[1] - k[3]);
    const off = 15 * s;
    const flat = gapY >= gapX;
    const p: Pt = flat ? [kx, g.y < ky ? k[1] - off : k[1] + k[3] + off] : [g.x < kx ? k[0] - off : k[0] + k[2] + off, ky];
    const base = flat ? 0 : Math.PI / 2;
    const lean = (r() > 0.5 ? 1 : -1) * 0.05;
    [lean, -lean, 0, lean * 3, -lean * 3].some((a) => run(p, turned([Math.cos(base), Math.sin(base)], a), turned([-Math.cos(base), -Math.sin(base)], a * 0.4), least));
  }
  for (const g of plan.hubs) {
    const d: Pt = [g.ax, g.ay];
    [0, 0.12, -0.12, 0.3, -0.3, 0.5, -0.5].some((a) => run([g.x, g.y], turned(d, a), turned([-d[0], -d[1]], a), least));
  }
  yield;
  for (const e of cutExits(plan.tile)) {
    const back: Pt = [-e.d[0], -e.d[1]];
    // A cut that faces the words turns until it passes them.
    const p: Pt = [e.p[0] + e.d[0] * 10, e.p[1] + e.d[1] * 10];
    [0, 0.2, -0.2, 0.45, -0.45, 0.75, -0.75, 1, -1].some((a) => run(p, turned(e.d, a), back, least));
  }
  yield;
  // A star of cracks leaves each main fracture on both sides.
  for (const g of plan.hubs) {
    for (let i = 0; i < 7; i++) {
      const q = (i - 3) * 0.27 + (r() - 0.5) * 0.12;
      const sd = i % 2 ? 1 : -1;
      const p: Pt = [g.x + g.ax * g.long * q - g.ay * sd * 16 * s, g.y + g.ay * g.long * q + g.ax * sd * 16 * s];
      const a = Math.atan2(g.ax * sd, -g.ay * sd) + (r() - 0.5) * 0.9;
      const d: Pt = [Math.cos(a), Math.sin(a)];
      run(p, d, [-d[0], -d[1]], least);
    }
  }
  // Slabs crack across their long side until they fit where they lie: shards by an opening, whole walls far from it.
  const big = (c: Pt) => {
    const e = plan.hubs.reduce((v, g) => Math.min(v, hubDist(g, c[0], c[1])), 3);
    return (7000 + 15000 * clamp(e - 0.25, 0, 1.6)) * s * s;
  };
  const done = new Set<Pt[]>();
  for (let guard = 0; guard < 260; guard++) {
    const k = slabs.findIndex((q) => !done.has(q) && polyArea(q) > big(centroid(q)));
    if (k < 0) break;
    const q = slabs[k];
    const c = centroid(q);
    const area = polyArea(q);
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (const v of q) {
      xx += (v[0] - c[0]) ** 2;
      yy += (v[1] - c[1]) ** 2;
      xy += (v[0] - c[0]) * (v[1] - c[1]);
    }
    const across = 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2;
    const bb = boxOf(q);
    let two: [Pt[], Pt[]] | null = null;
    for (let t = 0; t < 14 && !two; t++) {
      const spread = 0.12 + t * 0.05;
      const p: Pt = [c[0] + (r() - 0.5) * bb[2] * spread * 1.4, c[1] + (r() - 0.5) * bb[3] * spread * 1.4];
      if (!inside(q, p[0], p[1])) continue;
      const a = across + (r() - 0.5) * (0.7 + t * 0.15);
      const d: Pt = [Math.cos(a), Math.sin(a)];
      two = crackSlab(q, p, d, turned([-d[0], -d[1]], (r() - 0.5) * 0.3), plan, r, area * (t < 9 ? 0.26 : 0.15));
    }
    if (two) slabs = slabs.filter((_, i) => i !== k).concat(two);
    else done.add(q);
    if (guard % 6 === 5) yield;
  }
  return slabs;
}

/** The whole fracture at once. */
export function fracture(plan: FracturePlan, r: () => number): Pt[][] {
  const job = fractureSteps(plan, r);
  for (;;) {
    const q = job.next();
    if (q.done) return q.value;
  }
}

/** Whether a slab carries words or controls. */
export function holds(poly: Pt[], rects: VisRect[]): boolean {
  const bb = boxOf(poly);
  return rects.some((r) => {
    if (!meets(bb, r)) return false;
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 10; i++) if (inside(poly, r[0] + (r[2] * i) / 10, r[1] + (r[3] * j) / 4)) return true;
    return poly.some((p) => dRect(p[0], p[1], r) <= 0);
  });
}
