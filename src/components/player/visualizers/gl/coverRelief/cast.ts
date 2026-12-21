/*
 * The cover cast as a relief at the tile's backing size: its colours, and a height field of how far each pixel stands
 * from the cover's own ground (the median colour of its border) and from its neighbourhood, softened as a cast is so
 * the land has slopes rather than steps, then stretched to 0..1. The blurs run as canvas filters.
 */

// -- Type Imports --
import type { Scratch } from "../shared/paint";

export interface Cast {
  // Width and height in backing pixels; the tile is square, so both are n.
  n: number;
  // RGBA bytes, top row first.
  rgb: Uint8ClampedArray;
  // Height 0..1 per pixel.
  hgt: Float32Array;
}

const unit = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function context(cv: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const c = cv.getContext("2d", { willReadFrequently: true });
  if (!c) throw new Error("2d context unavailable");
  return c;
}

/** The value at the 96th percentile, never under 8. */
function high(arr: Float32Array): number {
  const s = arr.slice().sort();
  return Math.max(8, s[Math.floor(arr.length * 0.96)]);
}

/** Casts `rgba`, an n x n cover read top row first. */
export function castCover(scratch: Scratch, rgba: Uint8ClampedArray, n: number): Cast {
  const N = n * n;
  const rgb = new Uint8ClampedArray(rgba);
  const pic = scratch(n, n);
  context(pic).putImageData(new ImageData(rgb, n, n), 0, 0);
  const cv = scratch(n, n);
  const cx = context(cv);

  const ring: number[][] = [[], [], []];
  const e = Math.max(2, Math.round(n * 0.03));
  for (let y = 0; y < n; y += 2) {
    for (let x = 0; x < n; x += 2) {
      if (x >= e && y >= e && x < n - e && y < n - e) continue;
      const i = (y * n + x) * 4;
      ring[0].push(rgb[i]);
      ring[1].push(rgb[i + 1]);
      ring[2].push(rgb[i + 2]);
    }
  }
  const med = ring.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);

  // Two distances, each stretched to its own range: from the border's colour (what stands off the ground) and from
  // the colour around it (what stands off its own neighbourhood, so a dark figure in a bright pool rises too).
  // The blur lies over the sharp cover, so its faded border keeps the cover's own colour.
  cx.drawImage(pic, 0, 0);
  cx.filter = `blur(${Math.max(3, n / 12)}px)`;
  cx.drawImage(pic, 0, 0);
  cx.filter = "none";
  const near = cx.getImageData(0, 0, n, n).data;
  const dist = (i: number, r: number, g: number, b: number) => {
    const dr = rgb[i * 4] - r;
    const dg = rgb[i * 4 + 1] - g;
    const db = rgb[i * 4 + 2] - b;
    return Math.sqrt(0.3 * dr * dr + 0.55 * dg * dg + 0.15 * db * db);
  };
  const gd = new Float32Array(N);
  const ld = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    gd[i] = dist(i, med[0], med[1], med[2]);
    ld[i] = dist(i, near[i * 4], near[i * 4 + 1], near[i * 4 + 2]);
  }
  const gh = high(gd);
  const lh = high(ld);
  const HI = 1.2;
  const grey = new ImageData(n, n);
  for (let i = 0; i < N; i++) {
    const v = unit((0.5 * unit(gd[i] / gh) + 0.7 * unit(ld[i] / lh)) / HI) * 255;
    grey.data[i * 4] = grey.data[i * 4 + 1] = grey.data[i * 4 + 2] = v;
    grey.data[i * 4 + 3] = 255;
  }
  const src = scratch(n, n);
  context(src).putImageData(grey, 0, 0);
  const soft = (r: number) => {
    cx.filter = `blur(${r}px)`;
    cx.clearRect(0, 0, n, n);
    cx.drawImage(src, 0, 0);
    cx.filter = "none";
    return cx.getImageData(0, 0, n, n).data;
  };
  // A cast keeps the mass of a form and only the skin of a thin one: the broad blur is wide enough that a limb or a
  // line stands low, while a body, a planet or a block of letters rises whole.
  const broad = soft(Math.max(2, n / 30));
  const fine = soft(Math.max(0.6, n / 260));
  const hgt = new Float32Array(N);
  let top = 0;
  for (let i = 0; i < N; i++) {
    hgt[i] = (0.8 * broad[i * 4]) / 255 + (0.2 * fine[i * 4]) / 255;
    top = Math.max(top, hgt[i]);
  }
  const span = Math.max(0.05, top);
  for (let i = 0; i < N; i++) hgt[i] = Math.pow(hgt[i] / span, 0.85);
  return { n, rgb, hgt };
}
