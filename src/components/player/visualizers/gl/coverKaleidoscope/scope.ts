/*
 * The three-mirror scope Cover Kaleidoscope looks into when the tile is a small one in a corner: where its field
 * stands on the stage, and how its mirrors move. The three outer mirrors make a 30-60-90 chamber, the one shape
 * whose reflections cover the plane with twelve-sided rosettes; five inner mirrors cut the chamber into facets.
 * Loudness brings the inner mirrors in one after another, the bands lean on them, and a beat swings all of them to
 * the next figure, where they settle. Pure state in css px, y down.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";
import { quietRects } from "../shared/rings";

// -- Type Imports --
import type { KaleidoSignal } from "./motion";
import type { MockGeo } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

// A tile under this share of the stage's height is a small one, whatever place the layout names.
const SMALL = 0.3;

/** Whether the tile sits aside, in the corner or small, so the scope has the stage. */
export const isEyepiece = (geo: Pick<MockGeo, "tile" | "place">, h: number) => geo.place === "corner" || geo.tile[3] < h * SMALL;

/** The most dimmed rects the field takes. */
export const DIM_SLOTS = 10;

export interface ScopeField {
  // The rosette's centre, and the chamber's long leg: the centre to the middle of the rosette's side.
  x: number;
  y: number;
  a: number;
  // Where the reflections run out of light, and how much of it they lose there.
  dim: { rect: VisRect; k: number }[];
  // The line the light is gone at toward the stage's foot, or the stage's height.
  floor: number;
}

/** The largest circle in a box clear of the words, as x y r; between near equals, the one nearest the middle. */
function clearing(box: VisRect, words: readonly VisRect[]): [number, number, number] {
  const mx = box[0] + box[2] / 2;
  const my = box[1] + box[3] / 2;
  let best: [number, number, number] = [mx, my, 0];
  let top = -1e9;
  for (let y = box[1] + 24; y < box[1] + box[3]; y += 8) {
    for (let x = box[0] + 24; x < box[0] + box[2]; x += 8) {
      let r = Math.min(x - box[0], box[0] + box[2] - x, y - box[1], box[1] + box[3] - y);
      for (const q of words) r = Math.min(r, Math.hypot(Math.max(q[0] - x, 0, x - q[0] - q[2]), Math.max(q[1] - y, 0, y - q[1] - q[3])));
      const s = r - 0.12 * Math.hypot(x - mx, y - my);
      if (s > top) {
        top = s;
        best = [x, y, r];
      }
    }
  }
  return best;
}

/** Stands the field in the free part of the stage, its rosette whole and clear of the words. */
export function fieldFor(geo: Pick<MockGeo, "tile" | "hush" | "avoid" | "controls" | "floor" | "mask">, w: number, h: number): ScopeField {
  const x0 = geo.mask ? geo.mask[0] : 0;
  const x1 = geo.mask ? Math.min(w, geo.mask[0] + geo.mask[2]) : w;
  const floor = geo.floor ?? h;
  const words = quietRects({ hush: geo.hush, tile: geo.tile, place: "corner" });
  const dim = words.map((rect) => ({ rect, k: 1 }));
  for (const c of geo.controls) if (c.rect[1] < floor - 8) dim.push({ rect: c.rect, k: 0.95 });
  for (const rect of geo.avoid) dim.push({ rect, k: 0.3 });
  const at = clearing([x0, 0, x1 - x0, floor], words);
  return { x: at[0], y: at[1], a: clamp(at[2] * 0.93, 60, floor * 0.42), dim: dim.slice(0, DIM_SLOTS), floor };
}

/** Slides a field toward `aim`, so a resize never jumps it; what it dims for moves at once. */
export function slideField(f: ScopeField, aim: ScopeField, dt: number) {
  const k = ease(dt, 0.12);
  f.x += (aim.x - f.x) * k;
  f.y += (aim.y - f.y) * k;
  f.a += (aim.a - f.a) * k;
  f.dim = aim.dim;
  f.floor = aim.floor;
}

/** The inner mirrors: each a line with a normal at an angle from the long leg, at a distance from the centre. */
export const MIRRORS = 5;

/** One figure: the angle, rad, and the distance, in long legs, of each inner mirror. */
type Figure = readonly (readonly [number, number])[];

const deg = Math.PI / 180;
// Mirror 1 runs through the centre and splits the chamber's narrow corner; the others cut across it.
const FIGURES: readonly Figure[] = [
  [[48, 0.74], [103, 0], [-20, 0.36], [30, 0.98], [42, 0.17]],
  [[-26, 0.66], [107, 0], [52, 0.34], [12, 0.88], [-14, 0.19]],
  [[15, 0.8], [101, 0], [58, 0.42], [-8, 0.92], [34, 0.21]],
  [[62, 0.62], [109, 0], [8, 0.4], [30, 0.9], [-30, 0.15]],
  [[-12, 0.72], [104, 0], [38, 0.46], [44, 0.96], [4, 0.2]],
].map((f) => f.map(([a, d]) => [a * deg, d] as const));

// The distance at which a mirror stands clear of the whole chamber.
const CLEAR = 1.18;
// The order loudness brings the mirrors in.
const ORDER = [0, 3, 1, 4, 2];

export interface ScopeState {
  figure: number;
  ang: number[];
  dist: number[];
  vAng: number[];
  vDist: number[];
  // How many inner mirrors stand in the chamber, fractional.
  open: number;
  // Five band groups, low to high, eased.
  lv: number[];
  // The field's turn, the pieces' drift, and how much closer the mirrors stand when it is loud.
  turn: number;
  drift: number;
  size: number;
  seeded: boolean;
}

export function createScope(): ScopeState {
  const f = FIGURES[0];
  const zero = () => new Array<number>(MIRRORS).fill(0);
  return { figure: 0, ang: f.map((m) => m[0]), dist: f.map((m) => m[1]), vAng: zero(), vDist: zero(), open: 1, lv: zero(), turn: 0.2, drift: 0, size: 1, seeded: false };
}

/** The inner mirrors loudness asks for. */
export const mirrorsFor = (loudness: number) => 1 + (MIRRORS - 1) * clamp((loudness - 0.35) / 0.45, 0, 1);

const sizeFor = (loudness: number) => 1.06 - 0.18 * clamp((loudness - 0.3) / 0.6, 0, 1);

// The mirrors land on a figure in about a tenth of a second, a little past it and back.
const STIFF = 26;
const DAMP = 0.62;
const STEP = 1 / 120;

export function stepScope(m: ScopeState, s: KaleidoSignal, dt: number) {
  const group = (i: number) => {
    let b = 0;
    for (let k = 0; k < 4; k++) b += (s.bands[Math.min(s.bands.length - 1, i * 5 + k)] ?? 0) / 4;
    return b;
  };
  if (!m.seeded) {
    m.seeded = true;
    m.open = mirrorsFor(s.loudness);
    m.size = sizeFor(s.loudness);
    for (let i = 0; i < MIRRORS; i++) m.lv[i] = group(i);
  }
  if (s.beat > 0) {
    m.figure = (m.figure + 1) % FIGURES.length;
    m.turn += 0.03 * Math.min(1.6, s.beat);
  }
  const f = FIGURES[m.figure];
  const n = Math.max(1, Math.ceil(dt / STEP));
  const h = dt / n;
  for (let i = 0; i < MIRRORS; i++) {
    for (let q = 0; q < n; q++) {
      m.vAng[i] += h * (STIFF * STIFF * (f[i][0] - m.ang[i]) - 2 * DAMP * STIFF * m.vAng[i]);
      m.ang[i] += h * m.vAng[i];
      m.vDist[i] += h * (STIFF * STIFF * (f[i][1] - m.dist[i]) - 2 * DAMP * STIFF * m.vDist[i]);
      m.dist[i] += h * m.vDist[i];
    }
    m.lv[i] += (group(i) - m.lv[i]) * ease(dt, 0.09);
  }
  m.open += (mirrorsFor(s.loudness) - m.open) * ease(dt, 0.5);
  m.size += (sizeFor(s.loudness) - m.size) * ease(dt, 1.2);
  m.turn += dt * (0.012 + 0.03 * s.level);
  m.drift += dt * (0.1 + 0.28 * s.level);
}

/** Writes each inner mirror as its normal and distance, x y d, in the order the light meets them. */
export function mirrorLines(m: ScopeState, out: Float32Array): Float32Array {
  for (let i = 0; i < MIRRORS; i++) {
    const inn = clamp(m.open - ORDER[i], 0, 1);
    const u = inn * inn * (3 - 2 * inn);
    // Its band leans on each mirror, so the facets it bounds open and close.
    const lean = 0.1 * (m.lv[i] - 0.4);
    const through = i === 1;
    // The mirror through the centre comes in by turning, from the chamber's own side.
    const ang = through ? 120 * deg + (m.ang[i] - 120 * deg + lean * 0.8) * u : m.ang[i];
    out[i * 3] = Math.cos(ang);
    out[i * 3 + 1] = Math.sin(ang);
    out[i * 3 + 2] = through ? 0 : CLEAR + (m.dist[i] + lean - CLEAR) * u;
  }
  return out;
}
