/*
 * The relief drawn as Terrain draws land, one ridge per pixel row of the cast, voxel-style: per column the front row
 * (the bottom) goes first and a row only paints above what is already drawn, so each front row hides what is behind
 * it. With every row's lift at 0, each row sits in its own pixel row and the picture is the cover, pixel for pixel.
 */

// -- Type Imports --
import type { Cast } from "./cast";

export interface ReliefLook {
  // How far above the cast's top row the relief may rise, in backing pixels.
  up: number;
  // How strongly a slope takes or loses the light.
  kLit: number;
  // The depth over which a tall face darkens toward its foot, in backing pixels.
  foot: number;
  // Every `step`-th row carries a contour line, of colour `line` at strength `lineA`; 0 draws none.
  step: number;
  line: readonly [number, number, number];
  lineA: number;
  // The tile corner radius in backing pixels; the art inside the tile is cut to it.
  rad: number;
}

const between = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/**
 * How far the relief may stand, 0..1: it eases in while playing and out when paused, and a still lies flat, so the
 * resting tile is the cover exactly.
 */
export function stepStand(stand: number, playing: boolean, still: boolean, dt: number): number {
  if (still) return 0;
  return stand + ((playing ? 1 : 0) - stand) * (1 - Math.exp(-dt / 0.35));
}

/**
 * Writes the relief into `out`, n wide and n + look.up tall, RGBA. `amp` is each row's lift in backing pixels; `ybuf`
 * is scratch, n long.
 */
export function drawRelief(cs: Cast, amp: Float32Array, look: ReliefLook, out: Uint8ClampedArray, ybuf: Int32Array) {
  const { n, rgb: RGB, hgt: H2 } = cs;
  const { up, kLit, foot, step, line, lineA, rad } = look;
  const BH = n + up;
  out.fill(0);
  ybuf.fill(BH);
  for (let j = n - 1; j >= 0; j--) {
    const a = amp[j];
    const row = j * n;
    const contour = step > 0 && j % step === 0;
    const jb = Math.min(n - 1, j + 2) * n;
    const jf = Math.max(0, j - 2) * n;
    for (let x = 0; x < n; x++) {
      const k = row + x;
      let top = Math.round(up + j - H2[k] * a);
      if (top < 0) top = 0;
      const yb = ybuf[x];
      if (top >= yb) continue;
      // Slope light from the upper left: the face toward the light brightens, the far face falls into shade.
      const xl = x > 1 ? x - 2 : 0;
      const xr = x < n - 2 ? x + 2 : n - 1;
      const sl = (H2[jb + xr] - H2[jf + xl]) * 0.5 + (H2[row + xr] - H2[row + xl]) * 0.5;
      const lit = between(1 + sl * kLit * 2.2, 0.42, 1.5);
      const r0 = RGB[k * 4] * lit;
      const g0 = RGB[k * 4 + 1] * lit;
      const b0 = RGB[k * 4 + 2] * lit;
      const run = yb - top;
      for (let p = top; p < yb; p++) {
        const o = (p * n + x) * 4;
        if (run > 3) {
          // A tall face darkens toward its foot, where the row in front shadows it, and takes the light the land at
          // its foot throws back, so a dark form's side is a shaded wall, not a smear of its top.
          const u = Math.min(1, (p - top) / foot);
          const s = 1 - 0.4 * u;
          const bk = (Math.min(n - 1, Math.max(0, p - up)) * n + x) * 4;
          const m = 0.55 * u;
          out[o] = (r0 + (RGB[bk] * 0.8 - r0) * m) * s;
          out[o + 1] = (g0 + (RGB[bk + 1] * 0.8 - g0) * m) * s;
          out[o + 2] = (b0 + (RGB[bk + 2] * 0.8 - b0) * m) * s;
        } else {
          out[o] = r0;
          out[o + 1] = g0;
          out[o + 2] = b0;
        }
        out[o + 3] = 255;
      }
      if (contour) {
        const o = (top * n + x) * 4;
        out[o] += (line[0] - out[o]) * lineA;
        out[o + 1] += (line[1] - out[o + 1]) * lineA;
        out[o + 2] += (line[2] - out[o + 2]) * lineA;
      }
      ybuf[x] = top;
    }
  }
  roundCorners(out, ybuf, n, up, rad);
}

/**
 * Cuts the corners to radius r, with a one-pixel soft edge. The bottom corners sit on the tile; a top corner sits on
 * the land as it stands, its top the crown of the column just inside the curve, so a lifted edge is rounded too.
 */
function roundCorners(out: Uint8ClampedArray, crown: Int32Array, n: number, up: number, r: number) {
  const R = Math.min(Math.floor(n / 2), Math.ceil(r));
  if (R <= 0) return;
  const cut = (x: number, p: number, k: number) => {
    out[(p * n + x) * 4 + 3] *= k;
  };
  for (const side of [0, 1]) {
    const ref = crown[side ? n - 1 - R : R];
    for (let dx = 0; dx < R; dx++) {
      const x = side ? n - 1 - dx : dx;
      for (let p = crown[x]; p < ref; p++) cut(x, p, 0);
      for (let dy = 0; dy < R; dy++) {
        const k = between(r - Math.hypot(r - dx - 0.5, r - dy - 0.5) + 0.5, 0, 1);
        if (k >= 1) continue;
        if (ref + dy >= crown[x]) cut(x, ref + dy, k);
        cut(x, up + n - 1 - dy, k);
      }
    }
  }
}
