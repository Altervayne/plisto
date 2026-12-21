/*
 * The rows of Slit-scan: the cover cut into rows a backing pixel high, each drawn where the flow was its own delay
 * ago, with fading copies of where it was before that. The picture keeps its rounded corners on every row, so at
 * rest the rows join into the tile itself.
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

/** How far a row at `y` (from the top of a picture `h` tall) is cut in at each end by corners of radius `rad`. */
export function cornerInset(y: number, h: number, rad: number): number {
  const e = Math.max(rad - y, y - (h - rad));
  if (e <= 0) return 0;
  return rad - Math.sqrt(Math.max(0, rad * rad - Math.min(e, rad) ** 2));
}

function row(c: OffscreenCanvasRenderingContext2D, cover: OffscreenCanvas, j: number, src: number, hm: Home, x: number, s: number, dy: number) {
  const w = hm.w * s;
  const rad = hm.rad * s;
  const y = (j + 0.5) * dy;
  const cut = cornerInset(y, hm.h, rad);
  if (cut * 2 >= w) return;
  const sx = (cut / w) * cover.width;
  c.drawImage(cover, sx, j * src, cover.width - 2 * sx, src, hm.cx - w / 2 + x + cut, hm.y + j * dy, w - 2 * cut, dy + 0.8);
}

/** Draws the rows onto `art` and their wake onto `wake`, both already cleared and clipped. */
export function drawRows(art: OffscreenCanvasRenderingContext2D, wake: OffscreenCanvasRenderingContext2D, cover: OffscreenCanvas, f: Flow, hm: Home, p: RowPass) {
  const dy = hm.h / p.rows;
  const src = cover.height / p.rows;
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
      wake.globalAlpha = 0.8 * (1 - n / WAKE.length);
      row(wake, cover, j, src, hm, xo, so, dy);
    }
    row(art, cover, j, src, hm, xs + rip, ss, dy);
  }
  wake.globalAlpha = 1;
}
