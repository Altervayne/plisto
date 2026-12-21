/*
 * Pixel Sort's three pictures at 256 px, row-major and top row first: the sorted cover, the glow of the pixels that
 * move (the night bloom), and the day spill, white where nothing moves so a multiply leaves the ground as it is.
 */

// -- Local Imports --
import { SORT_SIZE } from "./sort";

// -- Type Imports --
import type { PixelSort } from "./sort";

/**
 * Writes the sorted cover into `img` and the bloom into `glow` (night) or `spill` (day). `rgb` is the cover at 256 px,
 * three values a pixel, row-major.
 */
export function rasterize(s: PixelSort, rgb: Float32Array, light: boolean, img: Uint8ClampedArray, glow: Uint8ClampedArray, spill: Uint8ClampedArray) {
  const N = SORT_SIZE;
  const { perm, heat } = s;
  const dim = s.wake * (light ? 1 : 0.94);
  const gl = light ? 0.35 : 0.8;
  const out = light ? spill : glow;
  for (let x = 0; x < N; x++) {
    const o = x * N;
    for (let y = 0; y < N; y++) {
      const src = perm[o + y];
      const c = (src * N + x) * 3;
      const p = (y * N + x) * 4;
      const h = heat[o + y];
      const r = rgb[c];
      const g = rgb[c + 1];
      const b = rgb[c + 2];
      // A displaced pixel stays lit, so the sorted stripes read as the live part of the display.
      const moved = Math.min(1, Math.abs(src - y) / 24);
      // A moving pixel brightens in its own colour with only a little white: the display driving it harder.
      const lift = dim * (1 + 1.1 * gl * h + (light ? 0.06 : 0.16) * moved);
      const white = 34 * gl * h + (light ? 0 : 8) * moved;
      img[p] = r * lift + white;
      img[p + 1] = g * lift + white;
      img[p + 2] = b * lift + white;
      img[p + 3] = 255;
      const e = Math.max(h, 0.45 * moved);
      if (light) {
        out[p] = 255 - (255 - r) * e;
        out[p + 1] = 255 - (255 - g) * e;
        out[p + 2] = 255 - (255 - b) * e;
      } else {
        out[p] = (r + 60) * e;
        out[p + 1] = (g + 60) * e;
        out[p + 2] = (b + 60) * e;
      }
      out[p + 3] = 255;
    }
  }
}
