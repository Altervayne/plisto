/*
 * The big forms of a cover as knife-cut outlines: the separate masses its height, its lights and its colours fall
 * into, each kept as a signed distance field in its own unit frame so a sheet can be cut to it at any size. Pure.
 */

// -- Local Imports --
import { boxBlur } from "../shared/coverPlay";

// -- Type Imports --
import type { CoverGrid } from "../shared/coverPlay";

export interface Mass {
  // Side of the square field, in cells.
  size: number;
  // Signed distance to the outline in half-extents of the mass, positive inside, over -SPAN..SPAN both ways.
  sd: Float32Array;
  // Share of the cover it takes.
  area: number;
  // The unit direction from the cover's centre to the mass, or 0,0 near the middle.
  from: [number, number];
}

/** How far a mass's field reaches past its own extent, in half-extents. */
export const SPAN = 1.35;
const FIELD = 96;

const FAR = 1e9;

/** Squared distance transform of one line, after Felzenszwalb and Huttenlocher. */
function line(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/** Distance from every cell of a w x w grid to the nearest cell where `on` holds, in cells. */
export function distanceTo(on: (i: number) => boolean, w: number): Float32Array {
  const g = new Float64Array(w * w);
  for (let i = 0; i < w * w; i++) g[i] = on(i) ? 0 : 1e7;
  const f = new Float64Array(w);
  const o = new Float64Array(w);
  const v = new Int32Array(w);
  const z = new Float64Array(w + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < w; y++) f[y] = g[y * w + x];
    line(f, w, o, v, z);
    for (let y = 0; y < w; y++) g[y * w + x] = o[y];
  }
  const out = new Float32Array(w * w);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    line(f, w, o, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(o[x]);
  }
  return out;
}

interface Blob {
  cells: number[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  edge: number;
}

/** The 4-connected parts of a mask, over `least` cells. */
function blobs(mask: Uint8Array, w: number, least: number): Blob[] {
  const seen = new Uint8Array(w * w);
  const out: Blob[] = [];
  for (let s = 0; s < w * w; s++) {
    if (!mask[s] || seen[s]) continue;
    const b: Blob = { cells: [s], x0: w, x1: 0, y0: w, y1: 0, edge: 0 };
    seen[s] = 1;
    for (let q = 0; q < b.cells.length; q++) {
      const i = b.cells[q];
      const x = i % w;
      const y = (i - x) / w;
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < w - 1 ? i + w : -1];
      for (const j of near) {
        if (j < 0) continue;
        if (!mask[j]) b.edge++;
        else if (!seen[j]) {
          seen[j] = 1;
          b.cells.push(j);
        }
      }
    }
    if (b.cells.length >= least) out.push(b);
  }
  return out;
}

/** How well a part of the cover would cut: large, a clear figure of its own, not a frame round others or a fray. */
function worth(b: Blob, w: number): number {
  const a = b.cells.length / (w * w);
  if (a > 0.38) return 0;
  const sides = (b.x0 < 2 ? 1 : 0) + (b.y0 < 2 ? 1 : 0) + (b.x1 > w - 3 ? 1 : 0) + (b.y1 > w - 3 ? 1 : 0);
  if (sides > 2) return 0;
  const wind = (b.edge * b.edge * 0.62) / (4 * Math.PI * b.cells.length);
  const figure = wind < 4.5 ? 0.75 + 0.1 * Math.max(0, wind - 1) : Math.max(0, 1.1 - (wind - 4.5) / 5);
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const slim = Math.min(1, 0.45 + (1.3 * Math.min(bw, bh)) / Math.max(bw, bh));
  const full = Math.min(1, 0.45 + (1.5 * b.cells.length) / (bw * bh));
  // A plain slab says little of the cover.
  const slab = b.cells.length > 0.88 * bw * bh ? 0.7 : 1;
  return Math.pow(Math.min(a, 0.2), 0.4) * figure * slim * full * slab * [1, 0.85, 0.5][sides];
}

/** Closes the holes of a blob smaller than `least` cells, so a speck in a figure is not cut out of it. */
function fill(b: Blob, w: number, least: number): Blob {
  const gap = new Uint8Array(w * w).fill(1);
  for (const i of b.cells) gap[i] = 0;
  const cells = b.cells.slice();
  for (const h of blobs(gap, w, 1)) if (h.cells.length < least && h.x0 > 0 && h.y0 > 0 && h.x1 < w - 1 && h.y1 < w - 1) cells.push(...h.cells);
  return { ...b, cells };
}

/** One blob as a field in its own frame. */
function field(b: Blob, w: number): Mass {
  const half = Math.max(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1) / 2;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const on = new Uint8Array(w * w);
  for (const i of b.cells) on[i] = 1;
  const S = FIELD;
  const m = new Float32Array(S * S);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const x = cx + ((i + 0.5) / S - 0.5) * 2 * SPAN * half;
      const y = cy + ((j + 0.5) / S - 0.5) * 2 * SPAN * half;
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      let v = 0;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const X = xi + dx;
        const Y = yi + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= w || !on[Y * w + X]) continue;
        v += (dx ? x - xi : 1 - x + xi) * (dy ? y - yi : 1 - y + yi);
      }
      m[j * S + i] = v;
    }
  }
  const soft = boxBlur(boxBlur(m, S, 2), S, 1);
  const inside = distanceTo((i) => soft[i] < 0.5, S);
  const outside = distanceTo((i) => soft[i] >= 0.5, S);
  const sd = new Float32Array(S * S);
  const unit = (2 * SPAN) / S;
  for (let i = 0; i < S * S; i++) sd[i] = (inside[i] - outside[i]) * unit;
  const fx = cx / w - 0.5;
  const fy = cy / w - 0.5;
  const fl = Math.hypot(fx, fy);
  return { size: S, sd: boxBlur(sd, S, 1), area: b.cells.length / (w * w), from: fl > 0.08 ? [fx / fl, fy / fl] : [0, 0] };
}

/** The share two blobs have in common, over the smaller. */
function overlap(a: Blob, b: Blob, w: number): number {
  const on = new Uint8Array(w * w);
  for (const i of a.cells) on[i] = 1;
  let n = 0;
  for (const i of b.cells) n += on[i];
  return n / Math.max(a.cells.length, b.cells.length);
}

/**
 * The masks a cover falls into, w x w: its height field, its light and its dark, each split at several levels; what is
 * lighter or darker than its own surroundings, which finds a figure standing half in shade; and each of its colours.
 */
export function masksOf(height: ArrayLike<number>, g: CoverGrid, hues: readonly (readonly number[])[]): Uint8Array[] {
  const w = g.cols;
  const N = w * w;
  const out: Uint8Array[] = [];
  const split = (f: ArrayLike<number>, cut: (i: number) => number, side: number) => {
    const m = new Uint8Array(N);
    for (let i = 0; i < N; i++) m[i] = (f[i] - cut(i)) * side > 0 ? 1 : 0;
    out.push(m);
  };
  const lum = boxBlur(boxBlur(g.norm, w, 1), w, 1);
  for (const f of [boxBlur(height, w, 2), lum]) {
    const sorted = Float32Array.from(f).sort();
    if (sorted[N - 1] - sorted[0] < 0.04) continue;
    for (const q of [0.12, 0.25, 0.5, 0.7, 0.85]) {
      const cut = sorted[Math.floor(q * (N - 1))];
      split(f, () => cut, 1);
      split(f, () => cut, -1);
    }
  }
  for (const r of [Math.round(w / 12), Math.round(w / 6)]) {
    const wide = boxBlur(boxBlur(lum, w, r), w, r >> 1);
    split(lum, (i) => wide[i] + 0.09, 1);
    split(lum, (i) => wide[i] - 0.09, -1);
  }
  const ch = [0, 1, 2].map((c) => boxBlur(Float32Array.from({ length: N }, (_, i) => g.rgb[i * 3 + c]), w, 2));
  const own = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    let best = 1e9;
    hues.forEach((h, j) => {
      const d = 0.8 * (ch[0][i] - h[0]) ** 2 + (ch[1][i] - h[1]) ** 2 + 0.8 * (ch[2][i] - h[2]) ** 2;
      if (d < best) {
        best = d;
        own[i] = j;
      }
    });
  }
  hues.forEach((_, j) => {
    out.push(own.map((o) => (o === j ? 1 : 0)));
    out.push(own.map((o) => (o === j ? 0 : 1)));
  });
  return out;
}

/**
 * The masses that make the clearest figures in a cover's masks, best first, at most `most` and no two alike. A cover
 * with no figure at all gives one round of card. `words` is how far each cell carries lettering, 0..1: a block of
 * words is no figure. Yields between masks, so a caller can spread the search over frames.
 */
export function* massesOf(masks: readonly Uint8Array[], w: number, words: ArrayLike<number> | null = null, most = 6): Generator<void, Mass[]> {
  const found: { b: Blob; s: number }[] = [];
  for (const m of masks) {
    for (const b of blobs(m, w, w * w * 0.007)) {
      let s = worth(b, w);
      if (s <= 0.05) continue;
      if (words) s *= 1 - 0.8 * (b.cells.reduce((n, c) => n + words[c], 0) / b.cells.length);
      if (s > 0.05) found.push({ b, s });
    }
    yield;
  }
  found.sort((a, b) => b.s - a.s);
  const kept: Blob[] = [];
  for (const { b } of found) {
    if (kept.length >= most) break;
    if (kept.every((k) => overlap(k, b, w) < 0.45)) kept.push(b);
  }
  if (kept.length === 0) {
    const cells: number[] = [];
    for (let i = 0; i < w * w; i++) if (Math.hypot((i % w) - w / 2, Math.floor(i / w) - w / 2) < w * 0.3) cells.push(i);
    kept.push({ cells, x0: w * 0.2, x1: w * 0.8, y0: w * 0.2, y1: w * 0.8, edge: 0 });
  }
  const out: Mass[] = [];
  for (const b of kept) {
    out.push(field(fill(b, w, Math.max(12, b.cells.length * 0.04)), w));
    yield;
  }
  return out;
}

/** Signed distance to a mass's outline at (u, v) in its frame, positive inside; past the field it keeps falling. */
export function massAt(m: Mass, u: number, v: number): number {
  const cu = u < -SPAN ? -SPAN : u > SPAN ? SPAN : u;
  const cv = v < -SPAN ? -SPAN : v > SPAN ? SPAN : v;
  const S = m.size;
  const x = Math.min(S - 1.001, Math.max(0, ((cu / SPAN + 1) / 2) * S - 0.5));
  const y = Math.min(S - 1.001, Math.max(0, ((cv / SPAN + 1) / 2) * S - 0.5));
  const i = x | 0;
  const j = y | 0;
  const a = x - i;
  const b = y - j;
  const k = j * S + i;
  const d = (m.sd[k] * (1 - a) + m.sd[k + 1] * a) * (1 - b) + (m.sd[k + S] * (1 - a) + m.sd[k + S + 1] * a) * b;
  return u === cu && v === cv ? d : d - Math.hypot(u - cu, v - cv);
}
