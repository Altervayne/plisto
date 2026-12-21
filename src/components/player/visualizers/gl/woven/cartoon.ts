/*
 * The weaver's reading of the cover for one loom: the basket of yarns cut from the cover's own colours, and per warp
 * end of every pick the yarn it takes, its brightness (to place the silk) and, in lettering, the two yarns of its
 * half-height passes. Picks count from the bottom of the tile, as the weft goes in. Pure, on typed arrays.
 */

// -- Local Imports --
import { letterAt } from "../shared/coverPlay";

// -- Type Imports --
import type { CoverGrid, Lettering } from "../shared/coverPlay";
import type { Rgb } from "../shared/paint";

export const YARNS = 14;

export interface Cartoon {
  ends: number;
  picks: number;
  yarn: Rgb[];
  // The yarn of each warp end, pick r at r * ends + q.
  pick: Uint8Array;
  // The stretched luma there, 0..1.
  lum: Float32Array;
  // In lettering, the yarns of the top and bottom half pass at 2 * (r * ends + q); -1 elsewhere.
  split: Int8Array;
}

// Hatching takes the pick order 0, 2, 3, 1 in fours, so two yarns interlock in teeth rather than in stripes.
const TH = [0.125, 0.625, 0.875, 0.375];

const clampInt = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);

/** A search for the nearest yarn and the runner-up, by a perceptual weighting. The result is reused between calls. */
function nearest(yarn: readonly Rgb[]) {
  const out = { a: 0, b: 0 };
  return (r: number, gg: number, b: number) => {
    let a = 0;
    let da = 1e12;
    let bb = 0;
    let db = 1e12;
    for (let k = 0; k < YARNS; k++) {
      const y = yarn[k];
      const d = (r - y[0]) ** 2 * 0.3 + (gg - y[1]) ** 2 * 0.55 + (b - y[2]) ** 2 * 0.15;
      if (d < da) {
        bb = a;
        db = da;
        a = k;
        da = d;
      } else if (d < db) {
        bb = k;
        db = d;
      }
    }
    out.a = a;
    out.b = bb;
    return out;
  };
}

/** Cuts the basket of yarns from `g`, the cover at ends x picks. */
export function cutYarns(g: CoverGrid): Rgb[] {
  const n = g.cols * g.rows;
  const px = g.rgb;
  // Seeded farthest first, so a colour the cover uses sparingly (white letters, a red sun) still gets its own yarn.
  const yarn: Rgb[] = [[px[0], px[1], px[2]]];
  while (yarn.length < YARNS) {
    let far = 0;
    let at = 0;
    for (let i = 0; i < n; i += 5) {
      let m = 1e12;
      for (const y of yarn) m = Math.min(m, (px[i * 3] - y[0]) ** 2 + (px[i * 3 + 1] - y[1]) ** 2 + (px[i * 3 + 2] - y[2]) ** 2);
      if (m > far) {
        far = m;
        at = i;
      }
    }
    yarn.push([px[at * 3], px[at * 3 + 1], px[at * 3 + 2]]);
  }

  const near = nearest(yarn);
  for (let it = 0; it < 9; it++) {
    const sum = new Float64Array(YARNS * 4);
    for (let i = 0; i < n; i += 2) {
      const na = near(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]).a;
      sum[na * 4] += px[i * 3];
      sum[na * 4 + 1] += px[i * 3 + 1];
      sum[na * 4 + 2] += px[i * 3 + 2];
      sum[na * 4 + 3]++;
    }
    for (let k = 0; k < YARNS; k++) {
      const c = sum[k * 4 + 3];
      if (c) yarn[k] = [sum[k * 4] / c, sum[k * 4 + 1] / c, sum[k * 4 + 2] / c];
    }
  }
  return yarn;
}

/**
 * Reads `g`, the cover at ends x picks, into a cartoon in `yarn`. `lt` is the lettering field and `big` the cover at
 * the field's own 256 px, where the lettering passes are sampled.
 */
export function readCartoon(g: CoverGrid, lt: Lettering, big: CoverGrid, yarn = cutYarns(g)): Cartoon {
  const N = g.cols;
  const rows = g.rows;
  const n = N * rows;
  const px = g.rgb;

  const near = nearest(yarn);

  // Lettering is woven as a tapestry weaver takes an inscription: two yarns only, letter and ground, in half-height
  // passes, so a stroke thinner than a pick still gets its own line of weft.
  const LG = big.cols;
  const ink = [0, 0, 0];
  const gr = [0, 0, 0];
  const half = (q: number, j: number, top: boolean) => {
    let on = 0;
    ink.fill(0);
    gr.fill(0);
    for (let b = 0; b < 2; b++) {
      for (let a = 0; a < 3; a++) {
        const u = (q + (a + 0.5) / 3) / N;
        const v = (j + (top ? 0 : 0.5) + (b + 0.5) / 4) / rows;
        const k = clampInt(Math.floor(v * LG), LG - 1) * LG + clampInt(Math.floor(u * LG), LG - 1);
        const isInk = lt.ink[k] > 0.5;
        const acc = isInk ? ink : gr;
        if (isInk) on++;
        for (let m = 0; m < 3; m++) acc[m] += big.rgb[k * 3 + m];
      }
    }
    const take = on >= 2 ? ink : gr;
    const cnt = on >= 2 ? on : 6 - on;
    return near(take[0] / cnt, take[1] / cnt, take[2] / cnt).a;
  };

  const pick = new Uint8Array(n);
  const lum = new Float32Array(n);
  const split = new Int8Array(n * 2).fill(-1);
  for (let r = 0; r < rows; r++) {
    const j = rows - 1 - r;
    for (let q = 0; q < N; q++) {
      const k = j * N + q;
      const o = r * N + q;
      const p0 = px[k * 3];
      const p1 = px[k * 3 + 1];
      const p2 = px[k * 3 + 2];
      const { a, b } = near(p0, p1, p2);
      // Hatch only a tone that lies between its two yarns; a tone off that line takes the nearer yarn whole.
      const A = yarn[a];
      const B = yarn[b];
      const ab0 = B[0] - A[0];
      const ab1 = B[1] - A[1];
      const ab2 = B[2] - A[2];
      const L2 = Math.max(1, ab0 ** 2 + ab1 ** 2 + ab2 ** 2);
      const t = ((p0 - A[0]) * ab0 + (p1 - A[1]) * ab1 + (p2 - A[2]) * ab2) / L2;
      const off = (p0 - A[0] - ab0 * t) ** 2 + (p1 - A[1] - ab1 * t) ** 2 + (p2 - A[2] - ab2 * t) ** 2;
      pick[o] = t > 0.18 && off < L2 * 0.12 && (t - 0.18) * 1.56 > TH[(r + (q >> 1)) % 4] ? b : a;
      lum[o] = g.norm[k];
      if (letterAt(lt.zone, (q + 0.5) / N, (j + 0.5) / rows) > 0.3) {
        split[o * 2] = half(q, j, true);
        split[o * 2 + 1] = half(q, j, false);
      }
    }
  }
  return { ends: N, picks: rows, yarn, pick, lum, split };
}
