/*
 * The card the canyon is cut from: the cover's own colours, gathered into a few and dealt to the sheets so that each
 * stands off the one below it. Pure.
 */

// -- Type Imports --
import type { CoverGrid } from "../shared/coverPlay";

type Lab = [number, number, number];
export type Ink = [number, number, number];

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** sRGB 0..255 to OKLab. */
export function toLab(r: number, g: number, b: number): Lab {
  const R = lin(r / 255);
  const G = lin(g / 255);
  const B = lin(b / 255);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab to sRGB 0..1, the chroma drawn in until the colour can be shown. */
export function toInk(c: Lab): Ink {
  let k = 1;
  let out: Ink = [0, 0, 0];
  for (let t = 0; t < 12; t++, k *= 0.88) {
    const l = (c[0] + (0.3963377774 * c[1] + 0.2158037573 * c[2]) * k) ** 3;
    const m = (c[0] - (0.1055613458 * c[1] + 0.0638541728 * c[2]) * k) ** 3;
    const s = (c[0] - (0.0894841775 * c[1] + 1.291485548 * c[2]) * k) ** 3;
    const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    out = [gam(Math.min(1, Math.max(0, v[0]))), gam(Math.min(1, Math.max(0, v[1]))), gam(Math.min(1, Math.max(0, v[2])))];
    if (v.every((x) => x > -0.002 && x < 1.002)) break;
  }
  return out;
}

export interface Hue {
  lab: Lab;
  // The same as sRGB, 0..255.
  rgb: Ink;
  share: number;
}

/** The cover's colours gathered into at most `k`, the farthest apart first. */
export function huesOf(g: CoverGrid, k = 8): Hue[] {
  const n = g.cols * g.rows;
  const px: Lab[] = [];
  for (let i = 0; i < n; i++) px.push(toLab(g.rgb[i * 3], g.rgb[i * 3 + 1], g.rgb[i * 3 + 2]));
  // Chroma counts for more, so a small bright accent is a colour of its own beside a large grey.
  const d2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + 7 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  const mean = px.reduce<Lab>((a, c) => [a[0] + c[0] / n, a[1] + c[1] / n, a[2] + c[2] / n], [0, 0, 0]);
  let seat = px.reduce((a, c) => (d2(c, mean) < d2(a, mean) ? c : a), px[0]);
  const near = new Float32Array(n).fill(1e9);
  const at: Lab[] = [];
  while (at.length < k) {
    at.push([...seat]);
    let far = 0;
    for (let i = 0; i < n; i++) {
      near[i] = Math.min(near[i], d2(px[i], seat));
      if (near[i] > near[far]) far = i;
    }
    if (near[far] < 0.0025) break;
    seat = px[far];
  }
  const count = new Array<number>(at.length).fill(0);
  for (let it = 0; it < 6; it++) {
    const sum = at.map(() => [0, 0, 0]);
    count.fill(0);
    for (const c of px) {
      let b = 0;
      for (let j = 1; j < at.length; j++) if (d2(c, at[j]) < d2(c, at[b])) b = j;
      count[b]++;
      for (let q = 0; q < 3; q++) sum[b][q] += c[q];
    }
    at.forEach((c, j) => {
      if (count[j]) for (let q = 0; q < 3; q++) c[q] = sum[j][q] / count[j];
    });
  }
  return at.map((lab, j) => ({ lab, rgb: toInk(lab).map((v) => v * 255) as Ink, share: count[j] / n })).filter((h) => h.share > 0.002);
}

/**
 * One ink per sheet, floor first, for the lightness each is asked to have: the cover's colour nearest that lightness,
 * favouring colour over grey and one not used by the sheets just under it, then moved most of the way there. Tones at
 * `quiet` lie under words: those take their lightness exactly and only a tint of the cover's commonest
 * colour.
 */
export function dealInks(hues: readonly Hue[], tones: readonly number[], quiet: readonly number[] = []): Ink[] {
  const used = hues.map(() => 0);
  let last = -1;
  const main = hues.reduce((a, h) => (h.share > a.share ? h : a), hues[0]).lab;
  return tones.map((L, i) => {
    if (quiet.includes(i)) {
      const tint = Math.min(1, (0.022 + 0.05 * (1 - L)) / Math.max(0.001, Math.hypot(main[1], main[2])));
      return toInk([L, main[1] * tint, main[2] * tint]);
    }
    let best = 0;
    let cost = 1e9;
    hues.forEach((h, j) => {
      const chroma = Math.hypot(h.lab[1], h.lab[2]);
      const c = Math.abs(h.lab[0] - L) * 1.1 - Math.min(0.16, chroma) * 1.2 + used[j] * 0.27 + (j === last ? 0.3 : 0) - Math.min(0.3, h.share) * 0.25;
      if (c < cost) {
        cost = c;
        best = j;
      }
    });
    used[best]++;
    last = best;
    const c = hues[best].lab;
    const l = c[0] + (L - c[0]) * 0.62;
    // A darkened or lightened colour keeps its depth of dye.
    const k = 1.25 * Math.min(1.25, Math.sqrt(Math.max(0.2, l) / Math.max(0.2, c[0])));
    return toInk([l, c[1] * k, c[2] * k]);
  });
}
