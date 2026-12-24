/*
 * The rows of Slit-scan: the cover cut into rows a backing pixel high, each laid where the flow was its own delay
 * ago, with fading copies of where it was before that. The picture keeps its rounded corners on every row, so at
 * rest the rows join into the tile itself. This lays the rows out; rowsGl.ts draws them.
 */

// -- Local Imports --
import { WAKE, remembered } from "./flow";

// -- Type Imports --
import type { Flow } from "./flow";
import type { Home } from "../shared/coverPlay";

export interface RowPass {
  rows: number;
  // Each row's delay in steps.
  delay: Float32Array;
  // 0..1, how deep the refraction ripple runs.
  ripple: number;
  phase: number;
}

/** Floats a row strip holds: left, top, right and bottom in css px, the cover columns it spans as 0..1, its source row and its strength. */
export const STRIP = 8;

/** Row strips in the order they are painted, refilled each frame. */
export interface Strips {
  data: Float32Array;
  count: number;
}

export const createStrips = (most: number): Strips => ({ data: new Float32Array(most * STRIP), count: 0 });

/** How far a row at `y` (from the top of a picture `h` tall) is cut in at each end by corners of radius `rad`. */
export function cornerInset(y: number, h: number, rad: number): number {
  const e = Math.max(rad - y, y - (h - rad));
  if (e <= 0) return 0;
  return rad - Math.sqrt(Math.max(0, rad * rad - Math.min(e, rad) ** 2));
}

function row(out: Strips, j: number, hm: Home, x: number, s: number, dy: number, alpha: number) {
  const w = hm.w * s;
  const rad = hm.rad * s;
  const cut = cornerInset((j + 0.5) * dy, hm.h, rad);
  if (cut * 2 >= w) return;
  const left = hm.cx - w / 2 + x + cut;
  const top = hm.y + j * dy;
  const { data } = out;
  let at = out.count++ * STRIP;
  data[at++] = left;
  data[at++] = top;
  data[at++] = left + w - 2 * cut;
  data[at++] = top + dy + 0.8;
  data[at++] = cut / w;
  data[at++] = 1 - cut / w;
  data[at++] = j;
  data[at] = alpha;
}

/** Lays the rows into `art` and their wake into `wake`. */
export function layRows(art: Strips, wake: Strips, f: Flow, hm: Home, p: RowPass) {
  const dy = hm.h / p.rows;
  art.count = 0;
  wake.count = 0;
  for (let j = 0; j < p.rows; j++) {
    const d = p.delay[j];
    // Refraction: two slow ripples crossing the rows, a few pixels deep at full level.
    const rip = hm.w * 0.012 * p.ripple * Math.sin(j * 0.19 + p.phase * 2.1) * Math.sin(j * 0.047 - p.phase * 0.7);
    const xs = remembered(f, f.hx, d);
    const ss = remembered(f, f.hs, d);
    for (let n = 0; n < WAKE.length; n++) {
      const xo = remembered(f, f.hx, d + WAKE[n]);
      const so = remembered(f, f.hs, d + WAKE[n]);
      if (Math.abs(xo - xs) < 1.5 && Math.abs(so - ss) < 0.004) continue;
      row(wake, j, hm, xo, so, dy, 0.8 * (1 - n / WAKE.length));
    }
    row(art, j, hm, xs + rip, ss, dy, 1);
  }
}
