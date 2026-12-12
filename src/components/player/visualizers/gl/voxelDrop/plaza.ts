/*
 * The Voxel Drop slab: the cover laid flat as an isometric grid of blocks, one per cover pixel, and cut where the
 * tile and the words stand. With the cover centered it is a wide plaza round the tile; round a lyric box it is the
 * same plaza round the box; in the corner place it is the largest diamond the room holds. Pure: the cover arrives as
 * pixels from `read`, and the block-to-block variation from `rnd`.
 *
 * Only the largest connected piece is kept, so a cut never leaves an island. Blocks behind a centered tile are not
 * built but still join the blocks either side of them, so the two sides of the cover are one piece.
 */

// -- Local Imports --
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";
import type { VoxelCube } from "./motion";

// The slab's thickness under a block at rest, in block units.
export const DEPTH = 1.6;

export interface VoxelCell {
  i: number;
  j: number;
  // The top centre at rest, in CSS px.
  sx: number;
  sy: number;
  col: MockRgb;
  rest: number;
  // The place along the slab from its left corner (0) to its right one (1), which band lifts it.
  u: number;
  vary: number;
  h: number;
  stack: number;
  cube: VoxelCube | null;
  shade: number;
}

export interface Plaza {
  // The block's half width and the slab's half extent in blocks.
  a: number;
  R: number;
  ox: number;
  oy: number;
  // The built blocks, back to front.
  cells: VoxelCell[];
  // The blocks a cube may wait over, by third of the slab.
  open: VoxelCell[][];
  // The places in the kept piece that are not built, behind a centered tile.
  hidden: { i: number; j: number }[];
}

// A rect a block may not stand in: x0, y0, x1, y1, and whether it is hard (cut) or soft (passed behind).
type Keep = [number, number, number, number, boolean];

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * Lays the slab out. `read(n)` gives the cover as n x n RGBA bytes, top row first, or null to colour the blocks with
 * the palette.
 */
export function layPlaza(st: MockStage, L: Room, read: (n: number) => Uint8ClampedArray | null, rnd: () => number): Plaza {
  const c = L.cover;
  const B = L.b;
  const center = L.center;
  let cyc = c.cy;
  let cxc = center ? c.cx : (B.x0 + B.x1) / 2;
  let a: number;
  let R: number;
  // A block of words that takes the middle of the room, as the lyric box does: the slab becomes a plaza round it.
  const box = center ? undefined : L.hush.find((q) => q[2] * q[3] > 0.2 * (B.x1 - B.x0) * (B.y1 - B.y0));
  if (center) {
    a = L.masked ? 16 : 19;
    R = Math.round((1.5 * (c.w / 2 + 44)) / a);
  } else if (box) {
    a = 19;
    R = Math.ceil((box[2] / 4 + box[3] / 2) / a) + 7;
    cxc = box[0] + box[2] / 2;
    cyc = box[1] + box[3] / 2;
  } else {
    // The slab is the cover itself: the largest diamond the room holds, off the tile and the words.
    const my = (B.y0 + B.y1) / 2 + 30;
    R = 13;
    a = Math.max(8, Math.min(26, Math.floor(Math.min((B.x1 - B.x0 - 30) / (4 * R + 2), (Math.min(my - B.y0, B.y1 - my) - 8) / (R + 3.0)))));
    cyc = my + a * 0.9;
  }
  const ox = cxc;
  const oy = cyc;
  const u = a;
  const keep: Keep[] = [];
  if (center) keep.push([c.x + a, c.y - a * 0.2, c.x + c.w - a, c.y + c.h - a * 0.5, false]);
  for (const q of L.hush) keep.push([q[0] - a - 14, q[1] - (DEPTH + 0.4) * u, q[0] + q[2] + a + 14, q[1] + q[3] + 2.7 * u, true]);
  if (!center) keep.push([L.tile[0] - a, L.tile[1] - u, L.tile[0] + L.tile[2] + a, L.tile[1] + L.tile[3] + 2.7 * u, true]);

  // The cover as one colour per block.
  const S = 2 * R + 1;
  const px = read(S);
  type Spot = { i: number; j: number; cell: VoxelCell | null; seen: boolean };
  const spots: Spot[] = [];
  let open: VoxelCell[][] = [[], [], []];
  const x0 = L.masked ? B.x0 + 10 : -a;
  const x1 = L.masked ? B.x1 - 10 : L.W + a;
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      const sx = ox + (i - j) * a;
      const sy = oy + ((i + j) * a) / 2;
      if (sx - a < x0 || sx + a > x1 || sy - 2.6 * u < B.y0 + 6 || sy + a / 2 + DEPTH * u > B.y1) continue;
      const under = keep.filter((k) => sx > k[0] && sx < k[2] && sy > k[1] && sy < k[3]);
      if (under.some((k) => k[4])) continue;
      // A block behind the tile is not built, but it still joins the blocks either side of it.
      if (under.length) {
        spots.push({ i, j, cell: null, seen: false });
        continue;
      }
      const o = ((j + R) * S + (i + R)) * 4;
      const col: MockRgb = px ? [px[o], px[o + 1], px[o + 2]] : st.palette[(i + j + 2 * R) % 3];
      const lum = (col[0] * 0.3 + col[1] * 0.59 + col[2] * 0.11) / 255;
      const uu = clamp((i - j + 2 * R) / (4 * R), 0, 1);
      const rest = center || box ? 0.15 + 0.75 * lum : 0.2 + 1.0 * lum;
      // A block's shade is fixed by its place in the picture, never by how high the music has it.
      const shade = 0.86 + 0.14 * clamp((rest + 0.5) / 2.5, 0, 1);
      const cell: VoxelCell = { i, j, sx, sy, col, rest, u: uu, vary: 0.88 + 0.12 * rnd(), h: 0, stack: 0, cube: null, shade };
      // A cube may wait over this block only if the air above it is clear of the tile and the words.
      const top = sy - 10 * u;
      const clear =
        top > 4 &&
        !keep.some((k) => sx + a > k[0] - 4 && sx - a < k[2] + 4 && sy > k[1] && top < k[3]) &&
        !(center && sx + a > c.x && sx - a < c.x + c.w && sy > c.y && top < c.y + c.h);
      if (clear) open[uu < 0.36 ? 0 : uu < 0.64 ? 1 : 2].push(cell);
      spots.push({ i, j, cell, seen: false });
    }
  }

  const at = new Map(spots.map((p) => [p.i + "," + p.j, p]));
  let best: Spot[] = [];
  for (const p of spots) {
    if (p.seen) continue;
    const part: Spot[] = [];
    const todo = [p];
    p.seen = true;
    while (todo.length) {
      const q = todo.pop() as Spot;
      part.push(q);
      for (const [di, dj] of NEIGHBOURS) {
        const n = at.get(q.i + di + "," + (q.j + dj));
        if (n && !n.seen) {
          n.seen = true;
          todo.push(n);
        }
      }
    }
    if (part.length > best.length) best = part;
  }
  const kept = new Set(best.map((p) => p.cell).filter((cell) => cell !== null));
  const cells = [...kept];
  open = open.map((o) => o.filter((cell) => kept.has(cell)));
  cells.sort((p, q) => p.i + p.j - (q.i + q.j) || p.i - q.i);
  const hidden = best.filter((p) => p.cell === null).map((p) => ({ i: p.i, j: p.j }));
  return { a, R, ox, oy, cells, open, hidden };
}
