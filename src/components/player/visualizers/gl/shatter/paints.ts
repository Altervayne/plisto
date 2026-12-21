/*
 * The mural's paints, mixed from the cover: its main colours as flat, full pigments spread over a usable range of
 * tones, so a cover with few colours still gives a mural with clear shapes. Pure, on the cover's colour grid.
 */

// -- Type Imports --
import type { CoverGrid } from "../shared/coverPlay";

export type Rgb = [number, number, number];

export interface Paints {
  // The two fields of the wall, the light one and the dark one.
  field: Rgb;
  dado: Rgb;
  // The loudest colour of the cover, and the one farthest from it.
  loud: Rgb;
  second: Rgb;
  // The cover's own light and dark.
  pale: Rgb;
  dark: Rgb;
}

export const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const chroma = (c: readonly number[]) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot((a[0] - b[0]) * 0.9, (a[1] - b[1]) * 1.2, (a[2] - b[2]) * 0.8);

/** The colour at a given luma, its hue kept and its chroma scaled by `k`. */
export function toned(c: readonly number[], to: number, k = 1): Rgb {
  const l = Math.max(1, luma(c));
  const g = to / l;
  const v = c.map((x) => to + (x * g - to) * k);
  // Past full scale the colour gives up chroma, not hue.
  const over = Math.max(...v);
  const f = over > 250 ? (250 - to) / (over - to) : 1;
  return v.map((x) => Math.max(0, Math.min(255, to + (x - to) * f))) as Rgb;
}

/** Groups the cells of a grid around `n` colours; each with its share of the cover. */
export function clusters(rgb: ArrayLike<number>, n: number): { c: Rgb; w: number }[] {
  const cells = Math.floor(rgb.length / 3);
  const at = (i: number): Rgb => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
  const seeds: Rgb[] = [];
  const mean: Rgb = [0, 0, 0];
  for (let i = 0; i < cells; i++) for (let k = 0; k < 3; k++) mean[k] += rgb[i * 3 + k] / cells;
  // The first seeds are the cells farthest from every seed so far, colourful ones first.
  let last: Rgb = mean;
  const near = new Float64Array(cells).fill(1e9);
  for (let j = 0; j < n; j++) {
    let best = 0;
    let bs = -1;
    for (let i = 0; i < cells; i++) {
      const c = at(i);
      near[i] = Math.min(near[i], dist(c, last));
      const v = near[i] * (1 + chroma(c) / 160);
      if (v > bs) {
        bs = v;
        best = i;
      }
    }
    last = at(best);
    seeds.push(last);
  }
  let out = seeds.map((c) => ({ c, w: 0 }));
  for (let round = 0; round < 6; round++) {
    const sum = out.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < cells; i++) {
      const c = at(i);
      let b = 0;
      for (let j = 1; j < out.length; j++) if (dist(c, out[j].c) < dist(c, out[b].c)) b = j;
      sum[b][0] += c[0];
      sum[b][1] += c[1];
      sum[b][2] += c[2];
      sum[b][3]++;
    }
    out = sum.filter((q) => q[3] > 0).map((q) => ({ c: [q[0] / q[3], q[1] / q[3], q[2] / q[3]] as Rgb, w: q[3] / cells }));
  }
  return out.sort((a, b) => b.w - a.w);
}

/** Mixes the mural's paints from a cover grid. */
export function mixPaints(g: Pick<CoverGrid, "rgb">): Paints {
  const set = clusters(g.rgb, 7);
  const loudest = set.reduce((a, b) => (chroma(b.c) * Math.sqrt(b.w + 0.01) > chroma(a.c) * Math.sqrt(a.w + 0.01) ? b : a));
  // Far in hue and not only in tone: both are compared at one luma.
  const flat = (c: Rgb) => toned(c, 110);
  const other = set.reduce((a, b) => (dist(flat(b.c), flat(loudest.c)) * Math.pow(b.w, 0.12) > dist(flat(a.c), flat(loudest.c)) * Math.pow(a.w, 0.12) ? b : a));
  const byTone = set.slice().sort((a, b) => luma(a.c) - luma(b.c));
  const main = set.find((q) => q !== loudest && q !== other) ?? set[0];
  // A muted colour is mixed fuller, so it still reads as paint beside grey concrete; a grey stays grey.
  const push = (c: Rgb) => {
    const k = chroma(flat(c));
    return k < 10 ? 1 : Math.max(1.15, Math.min(2.6, 78 / k));
  };
  // Ochres and oranges turn to mud when dark, so they are mixed light; blues, greens and reds hold a deep tone.
  const warm = (c: Rgb) => c[0] > c[1] && c[1] > c[2] * 1.05 && c[1] > c[0] * 0.55;
  const loudTone = warm(loudest.c) ? 152 : Math.max(96, Math.min(142, luma(loudest.c) * 1.25));
  const secondTone = warm(other.c) ? 164 : loudTone > 118 ? 78 : 158;
  return {
    loud: toned(loudest.c, loudTone, push(loudest.c)),
    second: toned(other.c, secondTone, push(other.c)),
    field: toned(main.c, 116, push(main.c) * 0.85),
    dado: toned(set[0].c, 52, push(set[0].c)),
    pale: toned(byTone[byTone.length - 1].c, 206, 0.8),
    dark: toned(byTone[0].c, 24, 1.1),
  };
}
