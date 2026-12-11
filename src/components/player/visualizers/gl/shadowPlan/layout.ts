/*
 * Shadow Plan's estate: blocks laid on a cell grid over the deck, clear of the words, the control row, the cover and
 * the queue. Seen from straight above the cover, a block's roof leans away from the eye as it rises, so each block's
 * height is cut at layout until its roof at full height stays off the words, the controls and the tile.
 */

// -- Local Imports --
import { clamp, grow, guards, meets, rng } from "../shared/concrete";

// -- Type Imports --
import type { Guards } from "../shared/concrete";
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export type BlockKind = "tower" | "slab" | "podium" | "low";

export interface Block {
  // The footprint on the deck.
  fp: VisRect;
  // The height the bands scale; the drawn height reaches at most 1.6 times it.
  top: number;
  kind: BlockKind;
  band: number;
  // How far a beat lunges it.
  mass: number;
  // Its distance from the eye, for drawing far blocks first.
  d: number;
  tone: number;
  lit: boolean;
  floors: number;
  // Where the lift head sits on the roof, 0..1 each way.
  box: [number, number];
  // The height drawn this frame.
  h: number;
}

export interface Estate {
  G: Guards;
  // The eye, over the cover's centre, and the night lamp, the tile's centre.
  cam: [number, number];
  lamp: [number, number];
  cell: number;
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  // The eye's height over the deck.
  pd: number;
  // Far blocks first.
  blocks: Block[];
  // Cells left as open deck.
  open: [number, number][];
  // Rects no footprint or deck furniture may meet.
  keep: VisRect[];
  // The layout's seeded stream, which the deck goes on drawing from.
  rnd: () => number;
}

// The most a drawn height reaches over a block's top.
export const MAX_LIFT = 1.6;

const SHAPES: [number, number, BlockKind][] = [
  [1, 1, "tower"],
  [3, 1, "slab"],
  [1, 3, "slab"],
  [1, 1, "tower"],
  [4, 1, "slab"],
  [1, 4, "slab"],
  [2, 2, "podium"],
  [2, 1, "low"],
  [1, 2, "low"],
];

/** The bounds of a footprint's roof drawn at height h, leaning away from the eye. */
export function roofRect(fp: VisRect, cam: [number, number], pd: number, h: number): VisRect {
  const k = 1 + h / pd;
  const x = cam[0] + (fp[0] - cam[0]) * k;
  const y = cam[1] + (fp[1] - cam[1]) * k;
  const x1 = Math.min(x, fp[0]);
  const y1 = Math.min(y, fp[1]);
  return [x1, y1, Math.max(x + fp[2] * k, fp[0] + fp[2]) - x1, Math.max(y + fp[3] * k, fp[1] + fp[3]) - y1];
}

/** The control groups as one strip of open deck, or null with no controls. */
function controlRow(ctrl: VisRect[]): VisRect | null {
  if (!ctrl.length) return null;
  const x = Math.min(...ctrl.map((q) => q[0]));
  const y = Math.min(...ctrl.map((q) => q[1]));
  return [x, y, Math.max(...ctrl.map((q) => q[0] + q[2])) - x, Math.max(...ctrl.map((q) => q[1] + q[3])) - y];
}

/** The rects a roof may never cover: the words, the control row and the tile, with a margin. */
export function hardRects(G: Guards): VisRect[] {
  const row = controlRow(G.ctrl);
  return G.text.concat(row ? [row] : [], [G.art]).map((q) => grow(q, 10));
}

export function layoutEstate(s: MockStage): Estate {
  const W = s.w;
  const H = s.h;
  const G = guards(s);
  const r = rng(41);
  const ambient = s.layout === "ambient";
  const cv = s.geo.cover;
  const cam: [number, number] = [cv[0] + cv[2] / 2, cv[1] + cv[3] / 2];
  const lamp: [number, number] = [G.art[0] + G.art[2] / 2, G.art[1] + G.art[3] / 2];
  const cell = ambient ? 46 : 40;
  const gap = 11;
  const pd = ambient ? 1250 : 820;
  const row = controlRow(G.ctrl);
  const keep = G.text.map((q) => grow(q, 18)).concat(row ? [grow(row, 12)] : [], [grow(G.art, G.center ? 26 : 14)]);
  if (G.queue) keep.push(G.queue);
  // With the cover in the corner the eye hangs over an empty square.
  if (!G.center) keep.push(grow(cv, -cv[2] * 0.14));
  const hard = hardRects(G);
  const x0 = -cell * 0.35;
  const y0 = -cell * 0.3;
  const nx = Math.ceil(W / cell) + 1;
  const ny = Math.ceil(H / cell) + 1;
  const occ = new Uint8Array(nx * ny);
  const blocks: Block[] = [];
  const open: [number, number][] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (occ[j * nx + i]) continue;
      if (r() < 0.24) {
        occ[j * nx + i] = 2;
        open.push([i, j]);
        continue;
      }
      const start = Math.floor(r() * SHAPES.length);
      for (let n = 0; n < SHAPES.length; n++) {
        const [cw, ch, kind] = SHAPES[(start + n) % SHAPES.length];
        if (i + cw > nx || j + ch > ny) continue;
        let free = true;
        for (let b = 0; b < ch && free; b++) {
          for (let a = 0; a < cw; a++) {
            if (occ[(j + b) * nx + i + a]) {
              free = false;
              break;
            }
          }
        }
        const fp: VisRect = [x0 + i * cell + gap / 2, y0 + j * cell + gap / 2, cw * cell - gap, ch * cell - gap];
        if (!free || keep.some((q) => meets(fp, q))) continue;
        let top =
          (kind === "tower" ? 150 + r() * 110 : kind === "slab" ? 70 + r() * 70 : kind === "podium" ? 28 + r() * 26 : 40 + r() * 45) *
          (ambient ? 1.12 : 1);
        while (top > 14 && hard.some((q) => meets(roofRect(fp, cam, pd, top * MAX_LIFT), q))) top *= 0.8;
        for (let b = 0; b < ch; b++) for (let a = 0; a < cw; a++) occ[(j + b) * nx + i + a] = 1;
        const cx = fp[0] + fp[2] / 2;
        const cy = fp[1] + fp[3] / 2;
        blocks.push({
          fp,
          top,
          kind,
          band: clamp(Math.floor((cx / W) * 24), 0, 23),
          mass: kind === "tower" ? 0.45 : kind === "slab" ? 0.8 : 1.1,
          d: Math.hypot(cx - cam[0], cy - cam[1]),
          tone: (r() - 0.5) * 16,
          lit: r() < 0.4,
          floors: Math.max(2, Math.round(top / 13)),
          box: [0.15 + r() * 0.5, 0.15 + r() * 0.5],
          h: top,
        });
        break;
      }
    }
  }
  blocks.sort((a, b) => b.d - a.d);
  return { G, cam, lamp, cell, x0, y0, nx, ny, pd, blocks, open, keep, rnd: r };
}
