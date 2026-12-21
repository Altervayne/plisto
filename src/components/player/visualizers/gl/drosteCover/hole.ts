/*
 * Where the inner copy of the cover hangs: the candidate spot with the least detail and the least colour distance
 * from the cover's mean under it, pulled a little toward the lower right, where the eye expects the picture in a
 * picture. It never hangs over the cover's lettering, and keeps off the very middle, where a subject sits.
 */

// -- Local Imports --
import { letterAt } from "../shared/coverPlay";

// -- Type Imports --
import type { CoverGrid, Lettering } from "../shared/coverPlay";

// The inner copy is the cover scaled down by this, in a moulding this wide (tile half-widths).
export const SCALE = 3.3;
export const FRAME = 0.06;

/** The side of the grid the placement reads. */
export const HOLE_GRID = 32;

/** The inner copy's centre in tile units: the tile spans -1..1, y down. `g` is the cover at HOLE_GRID cells. */
export function holeFor(g: CoverGrid, lt: Lettering): [number, number] {
  const n = g.cols;
  const a = 1 / SCALE + FRAME;
  let mr = 0;
  let mg = 0;
  let mb = 0;
  for (let i = 0; i < n * n; i++) {
    mr += g.rgb[i * 3];
    mg += g.rgb[i * 3 + 1];
    mb += g.rgb[i * 3 + 2];
  }
  mr /= n * n;
  mg /= n * n;
  mb /= n * n;
  const cost = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const r = x < n - 1 ? i + 1 : i;
      const d = y < n - 1 ? i + n : i;
      const grad = Math.abs(g.lum[i] - g.lum[r]) + Math.abs(g.lum[i] - g.lum[d]);
      const far = Math.hypot(g.rgb[i * 3] - mr, g.rgb[i * 3 + 1] - mg, g.rgb[i * 3 + 2] - mb) / 255;
      cost[i] = 3 * grad + 0.5 * far;
    }
  }
  let best: [number, number] = [0.25, 0.25];
  let bestCost = Infinity;
  const lim = 0.9 - a;
  for (let hy = -lim; hy <= lim + 1e-6; hy += lim / 4) {
    for (let hx = -lim; hx <= lim + 1e-6; hx += lim / 4) {
      let sum = 0;
      let cnt = 0;
      const x0 = Math.floor(((hx - a) * 0.5 + 0.5) * n);
      const x1 = Math.ceil(((hx + a) * 0.5 + 0.5) * n);
      const y0 = Math.floor(((hy - a) * 0.5 + 0.5) * n);
      const y1 = Math.ceil(((hy + a) * 0.5 + 0.5) * n);
      for (let y = Math.max(0, y0); y < Math.min(n, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(n, x1); x++) {
          sum += cost[y * n + x];
          cnt++;
        }
      }
      // The lettering under a 5 x 5 spread of points across the copy.
      let words = 0;
      for (let k = 0; k < 25; k++) {
        const u = (hx + a * ((k % 5) / 2 - 1)) * 0.5 + 0.5;
        const v = (hy + a * (Math.floor(k / 5) / 2 - 1)) * 0.5 + 0.5;
        words += letterAt(lt.zone, u, v) / 25;
      }
      const score = sum / Math.max(1, cnt) - 0.04 * (hx + hy) + 1.5 * words + 0.25 * Math.max(0, 0.45 - Math.hypot(hx, hy));
      if (score < bestCost) {
        bestCost = score;
        best = [hx, hy];
      }
    }
  }
  return best;
}
