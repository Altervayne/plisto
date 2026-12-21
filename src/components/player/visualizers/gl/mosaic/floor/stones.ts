/*
 * The stones Mosaic's floor is cut from: three marbles in the cover's own colours, each in three tones, and the
 * neutral stones between them. The marbles are held to one middle range of tone, under the tile's by night, so the
 * floor carries the colour and the tile keeps the light. A cover with hardly any colour gives three greys of its cast.
 */

// -- Local Imports --
import { clamp, mix } from "../../shared/lines";

// -- Type Imports --
import type { Stone } from "./mason";
import type { CoverGrid } from "../../shared/coverPlay";
import type { MockRgb } from "../../shared/mockStage";

export interface Marble {
  deep: Stone;
  base: Stone;
  pale: Stone;
}

export interface StoneBox {
  marbles: [Marble, Marble, Marble];
  // The ground an ornament stands on, and the stone its outlines are drawn in.
  field: Stone;
  line: Stone;
  // Between the two, for the open side of a pattern.
  mid: Stone;
  // The plain stone laid where words stand.
  quiet: Stone;
  // Mortar between laid stones, and the bed under stones still to come.
  grout: MockRgb;
  bed: MockRgb;
  // The colour the setting-out is painted in, and the snapped cord lines.
  earth: MockRgb;
  chalk: MockRgb;
}

const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** A colour moved to a tone, its hue and strength kept as far as the range allows. */
export function toned(c: readonly number[], l: number): MockRgb {
  const k = l / Math.max(6, luma(c));
  const s = c.map((v) => v * k);
  // What clips over the top is given back as white, so a pale tone stays the tone it was asked for.
  const over = Math.max(0, Math.max(...s) - 255) / Math.max(1, Math.max(...s));
  return mix(s.map((v) => clamp(v, 0, 255)), [l, l, l], clamp(over * 1.4, 0, 0.8));
}

/** The three colours of a cover that stand furthest apart, each weighed by how much of the cover it colours. */
export function accents(g: CoverGrid): MockRgb[] {
  const BINS = 24;
  const sum = Array.from({ length: BINS }, () => [0, 0, 0, 0]);
  const all = [0, 0, 0];
  const n = g.cols * g.rows;
  for (let i = 0; i < n; i++) {
    const c = [g.rgb[i * 3], g.rgb[i * 3 + 1], g.rgb[i * 3 + 2]];
    for (let q = 0; q < 3; q++) all[q] += c[q] / n;
    const mx = Math.max(...c);
    const mn = Math.min(...c);
    const d = mx - mn;
    if (d < 10) continue;
    const h = mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
    const w = (d / 255) ** 1.3 * (0.3 + mx / 255);
    const b = sum[Math.floor((h / 6) * BINS) % BINS];
    for (let q = 0; q < 3; q++) b[q] += c[q] * w;
    b[3] += w;
  }
  const out: { c: MockRgb; bin: number }[] = [];
  const total = sum.reduce((s, b) => s + b[3], 0);
  for (let k = 0; k < 3; k++) {
    let best = -1;
    let score = 0;
    for (let i = 0; i < BINS; i++) {
      if (sum[i][3] < Math.max(0.12, total * 0.012)) continue;
      let far = 1;
      for (const o of out) {
        const a = Math.abs(i - o.bin);
        far = Math.min(far, Math.min(a, BINS - a) / 7);
      }
      const s = Math.sqrt(sum[i][3]) * far * far;
      if (s > score) {
        score = s;
        best = i;
      }
    }
    if (best < 0) break;
    const b = sum[best];
    out.push({ c: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], bin: best });
  }
  const list = out.map((o) => o.c);
  // A cover of one hue still has its lights and its shadows: they are cut as the marbles the hues do not give.
  const order = Array.from({ length: n }, (_, i) => i).sort((p, q) => g.lum[q] - g.lum[p]);
  const mean = (from: number, to: number): MockRgb => {
    const s = [0, 0, 0];
    for (let i = from; i < to; i++) for (let q = 0; q < 3; q++) s[q] += g.rgb[order[i] * 3 + q] / (to - from);
    const l = luma(s);
    return s.map((v) => clamp(l + (v - l) * 1.25, 0, 255)) as MockRgb;
  };
  if (list.length === 0) list.push(mix(all, [128, 124, 118], 0.3));
  if (list.length === 1) list.push(mean(0, Math.max(1, Math.round(n * 0.05))));
  if (list.length === 2) list.push(toned(mean(Math.round(n * 0.55), n), 60));
  return list;
}

/** The stones for a cover and a theme. */
export function stoneBox(g: CoverGrid, ground: MockRgb, dark: boolean): StoneBox {
  const cols = accents(g);
  const plain = (c: MockRgb): Stone => ({ front: c, back: c });
  const rich = (c: MockRgb): MockRgb => {
    const l = luma(c);
    return [0, 1, 2].map((q) => clamp(l + (c[q] - l) * 1.25, 0, 255)) as MockRgb;
  };
  // Each marble keeps a little of its own lightness, so a pale colour and a deep one do not come out as one tone.
  // A dim cover gets a dimmer floor: its own lights set the ceiling the marbles stay under.
  const lights = Array.from(g.lum).sort((a, b) => b - a)[Math.floor(g.lum.length * 0.06)];
  const under = dark ? clamp(0.62 + 0.42 * lights, 0.7, 0.96) : 1;
  const own = cols.map((c) => clamp(luma(c) / 255, 0.15, 0.85));
  const tone = own.map((l) => (dark ? (60 + l * 124) * under : 58 + l * 112));
  const marbles = [0, 1, 2].map((i): Marble => {
    const next = rich(cols[(i + 1) % 3]);
    const me = rich(cols[i]);
    const cut = (k: number, fade: number): Stone => {
      const l = tone[i] * k;
      const soft = (c: MockRgb) => toned(mix(c, [luma(c), luma(c), luma(c)], fade), l);
      return { front: soft(me), back: soft(next) };
    };
    return { deep: cut(0.56, 0), base: cut(1, 0), pale: cut(1.4, 0.12) };
  }) as [Marble, Marble, Marble];
  const cast = mix(cols[0], cols[1], 0.5);
  const tint = (c: MockRgb, k: number) => mix(c, toned(cast, luma(c)), k);
  const warmest = cols.reduce((a, c) => (c[0] - c[2] > a[0] - a[2] ? c : a));
  return dark
    ? {
        marbles,
        field: plain(tint([46, 45, 50], 0.35)),
        line: plain(tint([186 * under, 178 * under, 163 * under], 0.12)),
        mid: plain(tint([112 * under, 107 * under, 101 * under], 0.18)),
        quiet: plain(tint(mix(ground, [40, 40, 45], 0.55), 0.22)),
        grout: mix(ground, [10, 10, 12], 0.5),
        bed: tint([74, 69, 66], 0.2),
        earth: toned(mix(rich(warmest), [178, 82, 54], 0.6), 118),
        chalk: [196, 190, 178],
      }
    : {
        marbles,
        field: plain(tint([226, 220, 208], 0.07)),
        line: plain(tint([62, 60, 66], 0.25)),
        mid: plain(tint([188, 181, 168], 0.12)),
        quiet: plain(tint(mix(ground, [236, 232, 224], 0.6), 0.05)),
        grout: tint([186, 179, 167], 0.08),
        bed: tint([222, 214, 200], 0.1),
        earth: toned(mix(rich(warmest), [178, 82, 54], 0.6), 98),
        chalk: [104, 98, 96],
      };
}
