/*
 * The lie of the canyon: where each sheet of card is cut. Beside a large tile the tile and the words stand on the
 * canyon's floor and the sheets step up from them to the stage's edges; beside a small one the tile and its words lie
 * on the top sheet and the canyon opens in the free part of the stage, down to a floor cut to the cover's chief form.
 * Every cut is made of the cover's masses, set large along the walls as headlands that widen and round off sheet by
 * sheet. Fields are signed distances in css px, positive on the card. Pure.
 */

// -- Local Imports --
import { massAt } from "./masses";

// -- Type Imports --
import type { Mass } from "./masses";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** How many sheets stand over the floor. */
export const SHEETS = 9;

export interface Lie {
  w: number;
  h: number;
  tile: VisRect;
  // Blocks of words and groups of controls.
  words: readonly VisRect[];
}

// How far each sheet shows out from under the one above it on a headland, a hairline and a broad step by turns, in
// css px on a stage 700 tall.
const SKIRT = [0, 6, 32, 40, 78, 87, 140, 152, 210];
// How much of the way from what must stay clear to the stage's edge each sheet leaves open, unevenly for the same
// reason.
const RIM = [0.28, 0.3, 0.44, 0.47, 0.58, 0.61, 0.71, 0.74, 0.84];
// The same round the hole beside a small tile, which starts at the floor's own outline.
const HOLE = [0, 0.05, 0.2, 0.25, 0.42, 0.47, 0.66, 0.84, 0.97];

// Forms closer than this run together, so no hairline is left where one meets a wall.
const SEAM = 14;
// How far the top sheet runs on past a small tile and its words, closed; it draws back as the canyon opens.
const LEDGE = 40;

interface Headland {
  mass: Mass;
  x: number;
  y: number;
  size: number;
  cos: number;
  sin: number;
  flip: number;
  // The highest sheet it is cut in.
  top: number;
}

export interface Canyon extends Lie {
  // The canyon opens in the free part of the stage, away from the tile.
  apart: boolean;
  // Where it is deepest; the sheets slide out from here as it opens.
  focus: [number, number];
  // The free radius round the focus.
  room: number;
  heads: Headland[];
  // The best of the masses: the floor's shape beside a small tile, the plinth under a large one.
  chief: { mass: Mass; x: number; y: number; size: number; cos: number; sin: number };
  swell: { mass: Mass; x: number; y: number; size: number; cos: number; sin: number };
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Distance to a rounded rect, negative inside. */
function toRect(x: number, y: number, r: VisRect, rad: number): number {
  const qx = Math.abs(x - r[0] - r[2] / 2) - r[2] / 2 + rad;
  const qy = Math.abs(y - r[1] - r[3] / 2) - r[3] / 2 + rad;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

/** The smaller of two, blended over `k`. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** Distance to everything that must stay clear, the gaps between neighbours filled. */
export function toQuiet(l: Lie, x: number, y: number): number {
  let d = toRect(x, y, l.tile, 24);
  for (const r of l.words) d = smin(d, toRect(x, y, r, Math.min(24, r[3] / 2)), 70);
  return d;
}

const toEdge = (l: Lie, x: number, y: number) => Math.min(x, y, l.w - x, l.h - y);

/** The words, with the controls along the foot of the stage joined into one block that runs off it. */
function joinFoot(l: Lie): VisRect[] {
  const low = l.words.filter((q) => q[1] + q[3] > l.h - 130);
  if (low.length === 0) return [...l.words];
  const x0 = Math.min(...low.map((q) => q[0]));
  const y0 = Math.min(...low.map((q) => q[1]));
  const x1 = Math.max(...low.map((q) => q[0] + q[2]));
  return l.words.filter((q) => !low.includes(q)).concat([[x0, y0, x1 - x0, l.h + 80 - y0]]);
}

/** Lays a canyon out for a stage and a cover's masses. `r` is a seeded stream in 0..1. */
export function layCanyon(stage: Lie, masses: readonly Mass[], r: () => number): Canyon {
  const { w, h, tile } = stage;
  const apart = tile[2] < 0.3 * Math.min(w, h);
  const lie = apart ? { ...stage, words: joinFoot(stage) } : stage;
  let focus: [number, number] = [tile[0] + tile[2] / 2, tile[1] + tile[3] / 2];
  let room = 0;
  if (apart) {
    for (let y = 40; y < h - 40; y += 10) {
      for (let x = 40; x < w - 40; x += 10) {
        // Leaning off the middle, away from the tile.
        const v = Math.min(toQuiet(lie, x, y), toEdge(lie, x, y)) - 0.12 * Math.abs(x - w * 0.6);
        if (v > room) {
          room = v;
          focus = [x, y];
        }
      }
    }
  }
  const turn = (a: number) => ({ cos: Math.cos(a), sin: Math.sin(a) });
  const heads: Headland[] = [];
  const count = Math.round((2 * (w + h)) / 330);
  const at0 = r();
  for (let i = 0; i < count; i++) {
    let s = ((i + at0 + (r() - 0.5) * 0.35) / count) * 2 * (w + h);
    s = (s + 2 * (w + h)) % (2 * (w + h));
    const p: [number, number] = s < w ? [s, 0] : s < w + h ? [w, s - w] : s < 2 * w + h ? [2 * w + h - s, h] : [0, 2 * (w + h) - s];
    const reach = apart ? Math.min(560, Math.hypot(p[0] - focus[0], p[1] - focus[1]) - room * (0.25 + 0.55 * r())) : Math.min(420, toQuiet(lie, p[0], p[1]));
    if (reach < 46) continue;
    const ox = p[0] - focus[0];
    const oy = p[1] - focus[1];
    const ol = Math.hypot(ox, oy) || 1;
    const out: [number, number] = [ox / ol, oy / ol];
    // The chief form comes back on every third headland, so the walls speak of the cover before anything else.
    const mass = masses[heads.length % 3 === 1 ? 0 : (heads.length + 1) % masses.length];
    // The side of the mass that met the cover's own border goes off the stage.
    const own = mass.from[0] || mass.from[1] ? Math.atan2(out[1], out[0]) - Math.atan2(mass.from[1], mass.from[0]) : 0;
    const size = clamp(reach * (0.44 + 0.2 * r()), 30, 320);
    const inset = reach * 0.94 - size;
    heads.push({
      mass,
      x: p[0] - out[0] * inset,
      y: p[1] - out[1] * inset,
      size,
      ...turn(clamp(Math.atan2(Math.sin(own), Math.cos(own)), -1.2, 1.2) + (r() - 0.5) * 0.7),
      flip: r() < 0.5 ? -1 : 1,
      top: (heads.length % 2 ? (apart ? 3 : 1) : 5) + Math.floor(r() * (apart ? 2 : 3)),
    });
  }
  const chief = apart
    ? { mass: masses[0], x: focus[0], y: focus[1], size: room * 0.62, ...turn((r() - 0.5) * 0.3) }
    : { mass: masses[0], x: focus[0], y: focus[1] + tile[3] * 0.18, size: Math.max(tile[2] * 0.95, Math.min(w, h) * 0.46), ...turn((r() - 0.5) * 0.5) };
  if (apart) {
    // One form hangs off the end of the ledge, so its outline is cut from the cover too.
    const near = lie.words.filter((q) => q[1] < tile[1] + tile[3] && q[1] + q[3] > tile[1]).concat([tile]);
    const end = Math.max(...near.map((q) => q[0] + q[2]));
    const foot = Math.max(...near.map((q) => q[1] + q[3]));
    heads.push({ mass: masses[1 % masses.length], x: end + foot * 0.34, y: foot * 0.42, size: foot * 0.72, ...turn((r() - 0.5) * 0.8), flip: 1, top: SHEETS - 1 });
  }
  const swell = { mass: masses[masses.length > 1 ? 1 : 0], x: w * (0.3 + 0.4 * r()), y: h * (0.3 + 0.4 * r()), size: Math.max(w, h) * 0.42, ...turn((r() - 0.5) * 2) };
  return { ...lie, apart, focus, room, heads, chief, swell };
}

/** Signed distance to the cut edge of sheet `i` (0 the lowest) at a stage point, positive on the card. */
export function cutAt(c: Canyon, i: number, x: number, y: number): number {
  const q = toQuiet(c, x, y);
  const e = Math.max(0, toEdge(c, x, y));
  const k = Math.min(c.w, c.h) / 700;
  const s = c.swell;
  const sx = (x - s.x) / s.size;
  const sy = (y - s.y) / s.size;
  const bend = clamp(massAt(s.mass, sx * s.cos + sy * s.sin, sy * s.cos - sx * s.sin), -0.6, 0.6);
  // The hole is cut round what must stay clear, or beside a small tile round the chief form.
  const f = c.chief;
  const fx = (x - f.x) / f.size;
  const fy = (y - f.y) / f.size;
  const form = massAt(f.mass, fx * f.cos + fy * f.sin, fy * f.cos - fx * f.sin) * f.size;
  const from = c.apart ? -form : q;
  const rim = c.apart ? HOLE[i] : RIM[i];
  const span = Math.max(1, Math.max(0, from) + e);
  let d = from - span * clamp(rim + (c.apart ? 0.9 * rim : 0.55) * bend * (1.05 - rim), c.apart ? 0 : 0.2, 0.99);
  for (const g of c.heads) {
    if (i > g.top) continue;
    const px = (x - g.x) / g.size;
    const py = (y - g.y) / g.size;
    // Too far off to reach past the card already here.
    if ((1.6 - Math.sqrt(px * px + py * py)) * g.size + SKIRT[g.top - i] * k + SEAM < d) continue;
    const v = massAt(g.mass, (px * g.cos + py * g.sin) * g.flip, py * g.cos - px * g.sin) * g.size + SKIRT[g.top - i] * k;
    d = smax(d, v, SEAM);
  }
  // The top sheets run on under the tile and the words.
  if (c.apart) return i > SHEETS - 3 ? smax(smax(d, 10 - e, 40), (LEDGE + 26 * (SHEETS - 1 - i)) * (1 + 0.35 * bend) - q, 90) : d;
  d = smin(d, q - 8 - 5 * i, 26);
  // The lowest sheet also lies under the tile and the words: a plinth cut to the chief form, in the floor's own tone.
  return i > 0 ? d : smax(d, form, 60);
}

/** Cuts rows `from` to `to` of sheet `i` into `out`, cols x rows cells over the stage, row by row from the top. */
export function cutSheet(c: Canyon, i: number, cols: number, rows: number, out: Float32Array, from = 0, to = rows) {
  for (let r = from; r < to; r++) {
    const y = ((r + 0.5) / rows) * c.h;
    for (let k = 0; k < cols; k++) out[r * cols + k] = cutAt(c, i, ((k + 0.5) / cols) * c.w, y);
  }
}
