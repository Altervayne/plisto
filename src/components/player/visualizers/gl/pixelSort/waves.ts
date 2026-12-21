/*
 * The values the network sorts: every wave is one column of the cover, its pixels dealt onto the lanes out of order
 * and routed through the comparators by their own light, so what leaves the network is sorted because the network
 * sorted it. Routes are fixed once per cover and layout; a frame only slides along them.
 */

// -- Local Imports --
import { run } from "./network";
import { clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { NetLayout } from "./layout";
import type { CoverGrid } from "../shared/coverPlay";

/** The number of different waves before the cover comes round again. */
export const WAVES = 40;

/** One value's way through: it rides lane[i] until s[i], where it crosses to lane[i + 1]. */
export interface Route {
  s: number[];
  lane: number[];
  // Whether each crossing is behind the tile.
  hid: boolean[];
  fill: string;
  tip: string;
  // Its place in the order values join in, and its share of the wave's length, both 0..1.
  order: number;
  len: number;
}

const hash = (k: number) => {
  const v = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** How much finer than the waves the cover is read. */
export const FINE = 4;

/** One pixel out of every FINE x FINE block of a cover grid: a mean of the block would grey the colours out. */
export function sample(g: CoverGrid): CoverGrid {
  const cols = g.cols / FINE;
  const rows = g.rows / FINE;
  const out: CoverGrid = { cols, rows, rgb: new Float32Array(cols * rows * 3), lum: new Float32Array(cols * rows), norm: new Float32Array(cols * rows) };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const c = j * cols + i;
      const k = (j * FINE + Math.floor(hash(c * 1.7) * FINE)) * g.cols + i * FINE + Math.floor(hash(c * 2.3 + 5) * FINE);
      out.lum[c] = g.lum[k];
      out.norm[c] = g.norm[k];
      for (let v = 0; v < 3; v++) out.rgb[c * 3 + v] = g.rgb[k * 3 + v];
    }
  }
  return out;
}

export interface Tones {
  // The light each cell is sorted by, 0..1, rising with the cover's own.
  key: Float32Array;
  rgb: Float32Array;
  // The plate's ink: the cover's mean hue at a middle tone.
  ink: [number, number, number];
  // The few coloured cells of a cover that is otherwise grey; empty on any other cover.
  accents: number[];
}

/**
 * The cover's cells as inks for the theme. Light is spread by rank as well as by value, so a dark cover still has a
 * full range, and it never reorders two cells of a column; night keeps every ink clear of the ground, day keeps it off paper.
 */
export function tones(g: CoverGrid, light: boolean): Tones {
  const cells = g.cols * g.rows;
  const idx = Array.from({ length: cells }, (_, i) => i).sort((a, b) => g.lum[a] - g.lum[b]);
  const key = new Float32Array(cells);
  const rgb = new Float32Array(cells * 3);
  // Ranked inside its own column too, since a wave is a column: every wave then leaves with the full range.
  const seen = new Int32Array(g.cols);
  for (const c of idx) key[c] = 0.4 * g.norm[c] + 0.6 * (seen[c % g.cols]++ / Math.max(1, g.rows - 1));
  // The mean of the coloured cells, for cells too dark or grey to hold a hue of their own.
  const mean = [0, 0, 0];
  let sum = 1e-6;
  for (let i = 0; i < cells; i++) {
    const p = [g.rgb[i * 3], g.rgb[i * 3 + 1], g.rgb[i * 3 + 2]];
    const w = Math.max(...p) - Math.min(...p) + 0.5;
    for (let k = 0; k < 3; k++) mean[k] += p[k] * w;
    sum += w;
  }
  for (let k = 0; k < 3; k++) mean[k] /= sum;
  const vivid = idx.filter((i) => Math.max(...g.rgb.subarray(i * 3, i * 3 + 3)) - Math.min(...g.rgb.subarray(i * 3, i * 3 + 3)) > 70);
  const accents = vivid.length < cells * 0.12 ? vivid : [];
  const [lo, hi] = light ? [0.1, 0.7] : [0.15, 0.86];
  const at = (c: readonly number[], want: number, sat: number): [number, number, number] => {
    const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const k = (want * 255) / Math.max(4, l);
    const out = c.map((v) => (l + (v - l) * sat) * k);
    // What a channel cannot carry goes to the others, so a bright ink pales instead of falling short.
    const over = Math.max(...out) - 255;
    if (over > 0) {
      const m = Math.max(...out);
      const u = clamp((255 - want * 255) / Math.max(1, m - want * 255), 0, 1);
      return mix([want * 255, want * 255, want * 255], out, u);
    }
    return mix(out, out, 0).map((v) => Math.max(0, v)) as [number, number, number];
  };
  for (let i = 0; i < cells; i++) {
    const p = [g.rgb[i * 3], g.rgb[i * 3 + 1], g.rgb[i * 3 + 2]];
    const own = clamp(g.lum[i] / 0.12, 0, 1);
    const c = at(mix(mean, p, own), lo + (hi - lo) * key[i] ** (light ? 1 : 1.15), light ? 1.5 : 1.3);
    rgb.set(c, i * 3);
  }
  return { key, rgb, ink: at(mean, light ? 0.3 : 0.42, light ? 1.1 : 0.8), accents };
}

/** Routes every wave of the cover through the network as it is laid out. */
export function routeWaves(net: NetLayout, tone: Tones, light: boolean): Route[][] {
  const { n, steps, placed } = net;
  const out: Route[][] = [];
  const keys = new Float32Array(n);
  for (let w = 0; w < WAVES; w++) {
    const deal = Array.from({ length: n }, (_, i) => i).sort((a, b) => hash(w * 97 + a) - hash(w * 97 + b));
    const wave: Route[] = deal.map((row, v) => {
      // A cover with a rare colour carries it on a few lanes of every wave, or the stage would lose it.
      const { accents } = tone;
      const rare = accents.length > 0 && row % 8 === 3;
      const cell = rare ? accents[Math.floor(hash(w * 13 + row) * accents.length)] : row * WAVES + w;
      const c = [tone.rgb[cell * 3], tone.rgb[cell * 3 + 1], tone.rgb[cell * 3 + 2]];
      keys[v] = tone.key[cell];
      return {
        s: [],
        lane: [v],
        hid: [],
        fill: rgba(c),
        tip: rgba(light ? mix(c, [0, 0, 0], 0.35) : mix(c, [255, 255, 255], 0.42)),
        order: hash(w * 31 + v * 7.3 + 2),
        len: 0.32 + 0.6 * hash(w * 53 + v * 3.1 + 9),
      };
    });
    const lanes = Int32Array.from({ length: n }, (_, i) => i);
    run(steps, keys, lanes, (s, c, down, up) => {
      const p = placed[s];
      const q = steps[s].comps[c];
      const g = Math.min(2.5, p.unit * 0.19);
      wave[down].s.push(p.x[c] + g);
      wave[down].lane.push(q.b);
      wave[up].s.push(p.x[c] - g);
      wave[up].lane.push(q.a);
      wave[down].hid.push(!p.y);
      wave[up].hid.push(!p.y);
    });
    out.push(wave);
  }
  return out;
}
