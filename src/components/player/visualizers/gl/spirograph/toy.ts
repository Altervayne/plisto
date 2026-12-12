/*
 * The Spirograph toy as geometry: a toothed ring round the cover and a wheel rolling inside it, or, where a block of
 * words holds the middle, a rack bent round that block with the wheel running round its outside. The wheel is sized
 * from a short list of tooth ratios so its petals fill the band between the cover and the ring and close after a few
 * turns. Pure functions of the room; nothing here draws.
 */

// -- Local Imports --
import { TAU, clamp, fitCircle, grow } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";

/** Where each pen sits along its spoke at rest, as a share of the wheel radius: bass, mids, highs. */
export const HOLES = [0.96, 0.7, 0.44] as const;

// Wheel teeth over ring teeth: each ratio closes after its numerator in turns.
export const RATIOS: readonly (readonly [number, number])[] = [
  [2, 15], [3, 20], [3, 16], [5, 24], [2, 9], [4, 15], [3, 10], [5, 16], [3, 8], [2, 5], [5, 12], [7, 16], [4, 9],
];

// The length of rack passed per radian of turn, and the corner radius of the rack.
const PACE = 150;
const RACK_RHO = 30;

/** A toothed bar with round corners laid about a block of words. */
export interface Rack {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  rho: number;
  // The straight run along the top and bottom, and down the sides.
  a: number;
  b: number;
  // The whole perimeter.
  P: number;
}

export interface Toy {
  cx: number;
  cy: number;
  // The ring radius; 0 when a rack stands in for the ring.
  R: number;
  // The wheel radius.
  r: number;
  rack: Rack | null;
}

/** The ratio whose wheel-to-ring share is nearest `want`. */
export function pickRatio(want: number): readonly [number, number] {
  let best = RATIOS[0];
  for (const q of RATIOS) if (Math.abs(q[0] / q[1] - want) < Math.abs(best[0] / best[1] - want)) best = q;
  return best;
}

/** Lays the toy out in the room. */
export function layToy(L: Room): Toy {
  const B = L.b;
  let cx = L.cover.cx;
  let cy = L.cover.cy;
  const over = L.hard.find((q) => cx > q[0] && cx < q[0] + q[2] && cy > q[1] && cy < q[1] + q[3]);
  if (over) {
    // The lyric box holds the middle. The rack goes round it, clear of the veil, and the wheel is as large as the
    // narrowest strip of room outside the rack lets its outer pen reach.
    const q = grow(over, 26);
    const room = Math.min(q[0] - B.x0, B.x1 - q[0] - q[2], q[1] - B.y0, B.y1 - q[1] - q[3]) - 6;
    const rack: Rack = { x0: q[0], y0: q[1], x1: q[0] + q[2], y1: q[1] + q[3], rho: RACK_RHO, a: q[2] - 2 * RACK_RHO, b: q[3] - 2 * RACK_RHO, P: 0 };
    rack.P = 2 * (rack.a + rack.b) + TAU * RACK_RHO;
    return { cx, cy, R: 0, r: clamp(room / (1 + HOLES[0] * 1.08), 16, 64), rack };
  }
  let R: number;
  if (L.center) R = Math.min(cx - B.x0, B.x1 - cx, cy - B.y0, B.y1 - cy) - 16;
  else {
    // With the cover in the corner the ring takes the largest clear circle, which a long title pushes off-centre.
    const fit = fitCircle(L, cx, cy);
    cx = fit.x;
    cy = fit.y;
    R = fit.R;
  }
  R /= 1.06;
  const rin = L.center ? L.cover.w * 0.5 * 1.08 : R * 0.36;
  const [n, d] = pickRatio((R - rin) / 2 / R);
  return { cx, cy, R, r: (R * n) / d, rack: null };
}

/** Wheel rotation per radian of turn. */
export const spin = (T: Toy) => (T.rack ? PACE / T.r : (T.R - T.r) / T.r);

/** The wheel at a turn: its centre and how far it has rotated. */
export function wheelAt(T: Toy, angle: number): [number, number, number] {
  const { r, rack } = T;
  if (!rack) {
    const c = T.R - r;
    return [T.cx + c * Math.cos(angle), T.cy + c * Math.sin(angle), -(c / r) * angle];
  }
  const { x0, y0, x1, y1, rho, a, b, P } = rack;
  const q = (Math.PI / 2) * rho;
  const out = rho + r;
  const H = Math.PI / 2;
  const laps = Math.floor((angle * PACE) / P);
  const base = (angle * PACE) / r + laps * TAU;
  let u = angle * PACE - laps * P;
  const bend = (ox: number, oy: number, from: number): [number, number, number] => [
    ox + out * Math.cos(from + u / rho),
    oy + out * Math.sin(from + u / rho),
    base + from + H + u / rho,
  ];
  if (u < a) return [x0 + rho + u, y0 - r, base];
  if ((u -= a) < q) return bend(x1 - rho, y0 + rho, -H);
  if ((u -= q) < b) return [x1 + r, y0 + rho + u, base + H];
  if ((u -= b) < q) return bend(x1 - rho, y1 - rho, 0);
  if ((u -= q) < a) return [x1 - rho - u, y1 + r, base + 2 * H];
  if ((u -= a) < q) return bend(x0 + rho, y1 - rho, H);
  if ((u -= q) < b) return [x0 - r, y1 - rho - u, base + 3 * H];
  u -= b;
  return bend(x0 + rho, y0 + rho, 2 * H);
}

/** Pen `j` at a turn, `h` of the way out along its spoke. */
export function penAt(T: Toy, j: number, angle: number, h: number): [number, number] {
  const w = wheelAt(T, angle);
  const rot = w[2] + (j * TAU) / 3;
  const d = T.r * h;
  return [w[0] + d * Math.cos(rot), w[1] + d * Math.sin(rot)];
}
