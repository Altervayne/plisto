/*
 * One whole pull rasterised in memory and drawn as a single image. A fillRect for every cell of a pull is far too
 * slow for the resting canvas, which lays all its pulls before any of them moves.
 *
 * The buffer is in the pull's own untilted frame at the pixel ratio: `u` runs along the travel, `v` along the blade.
 * Each cell is laid with its coverage of every pixel it touches, in the order fillRect would lay it.
 */

// -- Type Imports --
import type { Ctx2D, Rgb, Scratch } from "../shared/paint";

export interface StripRaster {
  // Clears the buffer for a pull covering this rect of the untilted frame, in CSS px.
  open: (across: boolean, u0: number, u1: number, v0: number, v1: number, dpr: number) => void;
  // The next cell of the current step, from v to v + h.
  cell: (v: number, h: number, col: Rgb, alpha: number) => void;
  // Lays the cells gathered since the last step over u to u + w.
  step: (u: number, w: number) => void;
  // Draws the finished pull into the context, which holds the pull's tilt.
  draw: (c: Ctx2D) => void;
}

export function createStripRaster(scratch: Scratch): StripRaster {
  let across = true;
  let ratio = 1;
  let left = 0;
  let top = 0;
  let nu = 0;
  let nv = 0;
  // Premultiplied RGBA: the whole pull, and the one step being gathered.
  let all = new Float32Array(0);
  let col = new Float32Array(0);
  let lo = 0;
  let hi = 0;
  let cv: OffscreenCanvas | null = null;

  return {
    open(a, u0, u1, v0, v1, dpr) {
      across = a;
      ratio = dpr;
      left = Math.floor(u0 * dpr);
      top = Math.floor(v0 * dpr);
      nu = Math.ceil(u1 * dpr) - left;
      nv = Math.ceil(v1 * dpr) - top;
      if (all.length < nu * nv * 4) all = new Float32Array(nu * nv * 4);
      else all.fill(0, 0, nu * nv * 4);
      if (col.length < nv * 4) col = new Float32Array(nv * 4);
      else col.fill(0);
      lo = nv;
      hi = 0;
    },
    cell(v, h, rgb, alpha) {
      const a = v * ratio - top;
      const b = a + h * ratio;
      const from = Math.max(0, Math.floor(a));
      const to = Math.min(nv, Math.ceil(b));
      for (let y = from; y < to; y++) {
        const s = alpha * (Math.min(b, y + 1) - Math.max(a, y));
        const k = 1 - s;
        const o = y * 4;
        col[o] = col[o] * k + rgb[0] * s;
        col[o + 1] = col[o + 1] * k + rgb[1] * s;
        col[o + 2] = col[o + 2] * k + rgb[2] * s;
        col[o + 3] = col[o + 3] * k + s;
      }
      if (from < lo) lo = from;
      if (to > hi) hi = to;
    },
    step(u, w) {
      const a = u * ratio - left;
      const b = a + w * ratio;
      const to = Math.min(nu, Math.ceil(b));
      for (let x = Math.max(0, Math.floor(a)); x < to; x++) {
        const cover = Math.min(b, x + 1) - Math.max(a, x);
        for (let y = lo; y < hi; y++) {
          const s = y * 4;
          const alpha = col[s + 3] * cover;
          if (alpha <= 0) continue;
          const k = 1 - alpha;
          const o = (across ? y * nu + x : x * nv + y) * 4;
          all[o] = all[o] * k + col[s] * cover;
          all[o + 1] = all[o + 1] * k + col[s + 1] * cover;
          all[o + 2] = all[o + 2] * k + col[s + 2] * cover;
          all[o + 3] = all[o + 3] * k + alpha;
        }
      }
      if (hi > lo) col.fill(0, lo * 4, hi * 4);
      lo = nv;
      hi = 0;
    },
    draw(c) {
      const w = across ? nu : nv;
      const h = across ? nv : nu;
      // The canvas only grows, so it is not reallocated for every pull.
      if (!cv || cv.width < w || cv.height < h) cv = scratch(Math.max(w, cv?.width ?? 0), Math.max(h, cv?.height ?? 0));
      const x = cv.getContext("2d");
      if (!x) return;
      const img = x.createImageData(w, h);
      const d = img.data;
      for (let o = 0; o < d.length; o += 4) {
        const alpha = all[o + 3];
        if (alpha <= 0) continue;
        d[o] = all[o] / alpha;
        d[o + 1] = all[o + 1] / alpha;
        d[o + 2] = all[o + 2] / alpha;
        d[o + 3] = alpha * 255;
      }
      x.putImageData(img, 0, 0);
      const ox = (across ? left : top) / ratio;
      const oy = (across ? top : left) / ratio;
      c.drawImage(cv, 0, 0, w, h, ox, oy, w / ratio, h / ratio);
    },
  };
}
