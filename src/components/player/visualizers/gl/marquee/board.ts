/*
 * Where the Marquee lamps stand. Around a centered cover in the Player the board is a zipper wrapped on three sides:
 * up the left, across the top and down the right, a dark square at each corner, the words read with their feet
 * toward the cover. The opening holds the cover and the words above it; the side runs end TITLE_CLEAR above the
 * words under the cover, whatever their width, so the app's title stands alone. Where the stage has a free band the
 * board is one straight run instead. Each lamp knows its place along the board and its row across it.
 */

// -- Local Imports --
import { GLYPH_ROWS } from "./strip";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";

// Board rows: two of headroom, a glyph, a gap, the rail.
export const BOARD_ROWS = 17;
export const BOARD_HEAD = 2;
export const BOARD_RAIL = BOARD_HEAD + GLYPH_ROWS + 1;
// The ground kept between the last lamp of a side run and the top of the words under the cover.
export const TITLE_CLEAR = 20;

export interface Lamp {
  x: number;
  y: number;
  // The place along the board, -1 for a corner square.
  s: number;
  // The row across the board, 0 at the far edge, the rail nearest the cover.
  v: number;
}

export interface Board {
  L: Room;
  // The lamp pitch, in css px.
  p: number;
  lamps: Lamp[];
  // Places along the board, and its middle, where the beat's wave starts.
  total: number;
  mid: number;
  // The afterglow each lamp holds.
  mem: Float32Array;
  // Per place along the board: the lift, the strip column and the strip shown there.
  ups: Float32Array;
  cols: Int32Array;
  from: (Float32Array | null)[];
}

function addRun(out: Lamp[], p: number, s0: number, n: number, x: number, y: number, ux: number, uy: number, vx: number, vy: number) {
  for (let k = 0; k < n; k++) {
    for (let v = 0; v < BOARD_ROWS; v++) {
      out.push({ x: x + (k + 0.5) * p * ux + (v + 0.5) * p * vx, y: y + (k + 0.5) * p * uy + (v + 0.5) * p * vy, s: s0 < 0 ? -1 : s0 + k, v });
    }
  }
}

export function layBoard(L: Room): Board {
  const lamps: Lamp[] = [];
  const B = L.b;
  const c = L.cover;
  let p: number;
  let total: number;
  if (L.center && L.masked) {
    const gap = 18;
    let top = c.y;
    let half = c.w / 2 + gap;
    let low = B.y1 - 2;
    for (const r of L.hush) {
      if (r[1] < c.y) {
        top = Math.min(top, r[1]);
        half = Math.max(half, c.cx - r[0] + 16, r[0] + r[2] - c.cx + 16);
      } else low = Math.min(low, r[1] - TITLE_CLEAR);
    }
    top -= 12;
    const side = Math.min(c.cx - half - B.x0 - 8, B.x1 - c.cx - half - 8);
    if (side < BOARD_ROWS * 3.2) {
      // Words above the cover too wide to pass a run beside them: the top run alone, across the column.
      const wide = B.x1 - B.x0 - 28;
      p = clamp(Math.min((top - B.y0 - 12) / BOARD_ROWS, wide / 100), 3.2, 9);
      total = Math.floor(wide / p);
      addRun(lamps, p, 0, total, (B.x0 + B.x1) / 2 - (total * p) / 2, top - BOARD_ROWS * p, 1, 0, 0, 1);
    } else {
      p = clamp(Math.min((top - B.y0 - 12) / BOARD_ROWS, side / BOARD_ROWS), 3.2, 9);
      const T = BOARD_ROWS * p;
      const nt = Math.round((2 * half) / p);
      const x0 = c.cx - (nt * p) / 2 - T;
      const x1 = c.cx + (nt * p) / 2 + T;
      const y0 = top - T;
      const ns = Math.max(0, Math.floor((low - top) / p));
      const yb = top + ns * p;
      addRun(lamps, p, 0, ns, x0, yb, 0, -1, 1, 0);
      addRun(lamps, p, -1, BOARD_ROWS, x0, y0, 1, 0, 0, 1);
      addRun(lamps, p, ns + BOARD_ROWS, nt, x0 + T, y0, 1, 0, 0, 1);
      addRun(lamps, p, -1, BOARD_ROWS, x1 - T, y0, 1, 0, 0, 1);
      addRun(lamps, p, ns + BOARD_ROWS + nt + BOARD_ROWS, ns, x1, top, 0, 1, -1, 0);
      total = ns * 2 + nt + BOARD_ROWS * 2;
    }
  } else {
    // One straight board: across the middle of a free stage, or in the wider of the bands above and below the cover
    // and the words.
    let y0: number;
    let y1: number;
    if (L.center) {
      let top = c.y;
      let bot = c.y + c.h;
      for (const r of L.hard) {
        top = Math.min(top, r[1]);
        bot = Math.max(bot, r[1] + r[3]);
      }
      const a = [B.y0 + 14, top - 18];
      const b = [bot + 18, B.y1 - 4];
      [y0, y1] = a[1] - a[0] >= 0.8 * (b[1] - b[0]) ? a : b;
    } else {
      let top = B.y0 + 14;
      for (const r of L.hard) if (r[0] < B.x1 && r[0] + r[2] > B.x0) top = Math.max(top, r[1] + r[3] + 22);
      y0 = top;
      y1 = B.y1 - 10;
    }
    const m = L.masked ? 14 : 34;
    const wide = B.x1 - B.x0 - 2 * m;
    p = clamp(Math.min((y1 - y0) / BOARD_ROWS, wide / 100), 3.2, 13);
    const n = Math.floor(wide / p);
    const yc = L.center ? (y0 + y1) / 2 : clamp(c.cy, y0 + (BOARD_ROWS * p) / 2, y1 - (BOARD_ROWS * p) / 2);
    addRun(lamps, p, 0, n, (B.x0 + B.x1) / 2 - (n * p) / 2, yc - (BOARD_ROWS * p) / 2, 1, 0, 0, 1);
    total = n;
  }
  return {
    L,
    p,
    lamps,
    total,
    mid: total / 2,
    mem: new Float32Array(lamps.length),
    ups: new Float32Array(total + 2),
    cols: new Int32Array(total + 2),
    from: new Array<Float32Array | null>(total + 2).fill(null),
  };
}
