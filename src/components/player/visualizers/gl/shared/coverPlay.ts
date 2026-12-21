/*
 * The shared parts of the cover-play scenes: the cover as a grid of its own pixels (top row first), the field that
 * says where the cover carries small lettering so a scene can set words the way its material would instead of
 * mangling them, and the tile's home rect and shadow. Pixel reads come in through a reader the scene hands over
 * (`readCover` in paint.ts), so this module imports nothing and the pure parts run on typed arrays.
 *
 * The Classic, Brutalist and Canvas kits a cover-play scene borrows are already covered by rings.ts, lines.ts,
 * concrete.ts and paint.ts; a scene imports those directly.
 */

// -- Type Imports --
import type { MockGeo } from "./mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

const unit = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/** The size every grid is resampled from. */
const SOURCE = 512;

export interface CoverGrid {
  cols: number;
  rows: number;
  // rgb as 0..255, three floats a cell, row by row from the top.
  rgb: Float32Array;
  // Luma, 0..1.
  lum: Float32Array;
  // The luma stretched to the cover's own range, so a dark low-contrast cover still has a full set of steps.
  norm: Float32Array;
}

/** Reads the cover as n x n RGBA bytes, top row first. */
export type CoverRead = (n: number) => Uint8ClampedArray;

/**
 * Where a cover's pixels come from. `key` is the cover bitmap, or one object the scene holds while the track has no
 * art; `tag` changes when a coverless track's stand-in colours do.
 */
export interface CoverSource {
  key: object;
  tag: string;
  read: CoverRead;
}

/** The source of a cover: its bitmap when there is one, else `none` with the palette as the tag. */
export function coverSource(cover: object | null, none: object, palette: readonly (readonly number[])[], read: CoverRead): CoverSource {
  return cover ? { key: cover, tag: "", read } : { key: none, tag: palette.map((c) => c.join(",")).join("|"), read };
}

/** An n x n RGBA read resampled to cols x rows, each cell the mean of the source pixels it covers. */
export function makeGrid(rgba: Uint8ClampedArray, n: number, cols: number, rows: number): CoverGrid {
  const cells = cols * rows;
  const rgb = new Float32Array(cells * 3);
  const lum = new Float32Array(cells);
  let lo = 1;
  let hi = 0;
  for (let j = 0; j < rows; j++) {
    const y0 = Math.min(n - 1, Math.floor((j * n) / rows));
    const y1 = Math.max(y0 + 1, Math.min(n, Math.ceil(((j + 1) * n) / rows)));
    for (let i = 0; i < cols; i++) {
      const x0 = Math.min(n - 1, Math.floor((i * n) / cols));
      const x1 = Math.max(x0 + 1, Math.min(n, Math.ceil(((i + 1) * n) / cols)));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = (y * n + x) * 4;
          r += rgba[p];
          g += rgba[p + 1];
          b += rgba[p + 2];
        }
      }
      const cnt = (x1 - x0) * (y1 - y0);
      const k = j * cols + i;
      rgb[k * 3] = r / cnt;
      rgb[k * 3 + 1] = g / cnt;
      rgb[k * 3 + 2] = b / cnt;
      lum[k] = (0.2126 * rgb[k * 3] + 0.7152 * rgb[k * 3 + 1] + 0.0722 * rgb[k * 3 + 2]) / 255;
      lo = Math.min(lo, lum[k]);
      hi = Math.max(hi, lum[k]);
    }
  }
  const span = Math.max(0.04, hi - lo);
  const norm = new Float32Array(cells);
  for (let k = 0; k < cells; k++) norm[k] = (lum[k] - lo) / span;
  return { cols, rows, rgb, lum, norm };
}

interface PerCover {
  tag: string;
  base: Uint8ClampedArray | null;
  grids: Map<string, CoverGrid>;
  text: Lettering | null;
}

const perCover = new WeakMap<object, PerCover>();

function entry(src: CoverSource): PerCover {
  let e = perCover.get(src.key);
  if (!e || e.tag !== src.tag) {
    e = { tag: src.tag, base: null, grids: new Map(), text: null };
    perCover.set(src.key, e);
  }
  return e;
}

/**
 * The cover resampled to cols x rows, row by row from the top. Cached per cover and size, so a scene can ask every
 * frame; the cover is read once, at 512 px.
 */
export function grid(src: CoverSource, cols: number, rows: number): CoverGrid {
  const e = entry(src);
  const id = `${cols}x${rows}`;
  let g = e.grids.get(id);
  if (!g) {
    e.base ??= src.read(SOURCE);
    g = makeGrid(e.base, SOURCE, cols, rows);
    e.grids.set(id, g);
  }
  return g;
}

/** Box blur of a size x size field with an integral image, radius r cells, edges clamped. */
export function boxBlur(src: ArrayLike<number>, size: number, r: number): Float32Array {
  const S = size + 1;
  const sum = new Float64Array(S * S);
  const out = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    let row = 0;
    for (let i = 0; i < size; i++) {
      row += src[j * size + i];
      sum[(j + 1) * S + i + 1] = sum[j * S + i + 1] + row;
    }
  }
  for (let j = 0; j < size; j++) {
    const y0 = Math.max(0, j - r);
    const y1 = Math.min(size, j + r + 1);
    for (let i = 0; i < size; i++) {
      const x0 = Math.max(0, i - r);
      const x1 = Math.min(size, i + r + 1);
      out[j * size + i] = (sum[y1 * S + x1] - sum[y0 * S + x1] - sum[y1 * S + x0] + sum[y0 * S + x0]) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** Where a cover carries small lettering, at 256 px. */
export interface Lettering {
  size: number;
  // 0..1, high over a run of letters and their margin.
  zone: Float32Array;
  // 1 on the strokes themselves (the minority side of the local tone), 0 on the ground between them.
  ink: Float32Array;
  // The strongest zone value anywhere.
  any: number;
  // The two colours of the lettering, averaged over the zones, or null with no lettering.
  inkRgb: [number, number, number] | null;
  groundRgb: [number, number, number] | null;
}

/**
 * The lettering field from the cover at 512 px and 256 px. Lettering is fine, dense, two-toned contrast with a calm
 * surround: grain is smoothed away first, and a single large edge is too sparse to pass, so a photo's horizon or a
 * figure's outline is not taken for words. Measured on the stretched luma, so a low title on a dark cover counts.
 */
export function lettersOf(big: CoverGrid, small: CoverGrid): Lettering {
  const B = big.cols;
  const S = small.cols;
  const L = boxBlur(big.norm, B, 1);
  const near = boxBlur(L, B, 3);
  // Stroke edges both ways: a tone flip against the local mean, across x and across y. A lone edge flips once per
  // line and only one way; a run of letters flips often, both ways.
  const th = new Float32Array(B * B);
  const tv = new Float32Array(B * B);
  const TAU_EDGE = 0.12;
  for (let j = 0; j < B - 1; j++) {
    for (let i = 0; i < B - 1; i++) {
      const k = j * B + i;
      const d = L[k] - near[k];
      const dx = L[k + 1] - near[k + 1];
      const dy = L[k + B] - near[k + B];
      if (d * dx < 0 && Math.abs(d - dx) > TAU_EDGE) th[k] = 1;
      if (d * dy < 0 && Math.abs(d - dy) > TAU_EDGE) tv[k] = 1;
    }
  }
  const h = boxBlur(th, B, 12);
  const v = boxBlur(tv, B, 12);
  const raw = new Float32Array(B * B);
  for (let k = 0; k < B * B; k++) raw[k] = unit((Math.min(h[k], v[k]) - 0.011) / 0.014);
  const zb = boxBlur(raw, B, 10);
  // Down to 256: the zone grows a little round the run, and ink is the minority side of the local tone inside it.
  const Ls = boxBlur(small.norm, S, 0);
  const wide = boxBlur(Ls, S, 8);
  const zone = new Float32Array(S * S);
  const up = new Float32Array(S * S);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const k = j * 2 * B + i * 2;
      zone[j * S + i] = unit((zb[k] + zb[k + 1] + zb[k + B] + zb[k + B + 1]) * 0.25 * 2.2);
      up[j * S + i] = Ls[j * S + i] > wide[j * S + i] ? 1 : 0;
    }
  }
  const share = boxBlur(up, S, 10);
  const ink = new Float32Array(S * S);
  const ir = [0, 0, 0, 0];
  const gr = [0, 0, 0, 0];
  let any = 0;
  for (let i = 0; i < S * S; i++) {
    any = Math.max(any, zone[i]);
    if (zone[i] < 0.2) continue;
    const d = Ls[i] - wide[i];
    ink[i] = unit((share[i] < 0.5 ? d : -d) / 0.06 + 0.5);
    const acc = ink[i] > 0.5 ? ir : gr;
    acc[0] += small.rgb[i * 3];
    acc[1] += small.rgb[i * 3 + 1];
    acc[2] += small.rgb[i * 3 + 2];
    acc[3]++;
  }
  const avg = (a: number[]): [number, number, number] | null => (a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3]] : null);
  return { size: S, zone, ink, any, inkRgb: avg(ir), groundRgb: avg(gr) };
}

/** The lettering field of a cover, cached with it. */
export function letters(src: CoverSource): Lettering {
  const e = entry(src);
  e.text ??= lettersOf(grid(src, SOURCE, SOURCE), grid(src, 256, 256));
  return e.text;
}

/** Bilinear read of a 256 px lettering field at a unit-square uv. */
export function letterAt(field: ArrayLike<number>, u: number, v: number): number {
  const S = 256;
  const x = unit(u * S - 0.5, 0, S - 1);
  const y = unit(v * S - 0.5, 0, S - 1);
  const i = Math.floor(x);
  const j = Math.floor(y);
  const i1 = Math.min(S - 1, i + 1);
  const j1 = Math.min(S - 1, j + 1);
  const a = x - i;
  const b = y - j;
  return (field[j * S + i] * (1 - a) + field[j * S + i1] * a) * (1 - b) + (field[j1 * S + i] * (1 - a) + field[j1 * S + i1] * a) * b;
}

/** The rects of the control groups, in css px. */
export function controlRects(geo: Pick<MockGeo, "controls">): VisRect[] {
  return geo.controls.map((q) => q.rect);
}

export interface Home {
  r: VisRect;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  rad: number;
}

/**
 * The cover's home: the visible tile rect (the centred cover, or the corner tile) and its radius. A cover-play scene
 * draws the cover there itself, since the app hides its own art.
 */
export function home(geo: Pick<MockGeo, "tile" | "tileRadius" | "radius">): Home {
  const r = geo.tile;
  return { r, x: r[0], y: r[1], w: r[2], h: r[3], cx: r[0] + r[2] / 2, cy: r[1] + r[3] / 2, rad: geo.tileRadius || geo.radius || 12 };
}

/** The tile's own drop shadow, drawn under a scene's cover. `k` scales its strength. */
export function shadow(c: OffscreenCanvasRenderingContext2D, h: Home, light: boolean, k = 1) {
  c.save();
  c.shadowColor = light ? `rgba(20, 20, 45, ${0.35 * k})` : `rgba(0, 0, 0, ${0.75 * k})`;
  c.shadowBlur = 40;
  c.shadowOffsetY = 18;
  c.fillStyle = light ? "rgba(255,255,255,1)" : "rgba(0,0,0,1)";
  c.beginPath();
  c.roundRect(h.x + 4, h.y + 4, h.w - 8, h.h - 8, h.rad);
  c.fill();
  c.restore();
}
