/*
 * The dyer of the great kilim: from the cover's own pixels, the yarns the stage is woven in. Colours are picked in
 * OKLCh by how much of the cover they hold and how far they sit from the ones already picked, then dyed to a set
 * depth, so a dark cover still gives a strong cloth and the tile stays the brightest thing on the stage. A cover with
 * one hue is woven in depths of it with undyed wool. Pure, on typed arrays.
 */

// -- Type Imports --
import type { CoverGrid } from "../shared/coverPlay";
import type { Rgb } from "../shared/paint";

/** Lightness, chroma and hue in radians. */
export type Lch = [number, number, number];

/** The yarns by name: the value is the slot a draft cell carries. */
export const YARN = { ground: 0, tone: 1, outline: 2, main: 3, mainDeep: 4, second: 5, secondDeep: 6, accent: 7, wool: 8, third: 9 } as const;
export const YARN_COUNT = 10;

/** Dye lots of each yarn, from the dull lot a quiet passage takes to the bright one of a loud passage. */
export const LOTS = 4;

const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const gam = (v: number) => {
  const c = v <= 0 ? 0 : v >= 1 ? 1 : v;
  return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
};

export function toLch(r: number, g: number, b: number): Lch {
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), Math.atan2(bb, a)];
}

export function fromLch([L, C, h]: Lch): Rgb {
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

/** The shorter way round between two hues, 0..PI. */
export function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}

interface Pick {
  share: number;
  c: Lch;
}

/** The cover's hues in 24 sectors and its neutrals by weight, each with the mean colour of its pixels. */
function sectors(g: CoverGrid): { hues: Pick[]; dark: Lch; light: Lch } {
  const n = g.cols * g.rows;
  const acc = Array.from({ length: 24 }, () => [0, 0, 0, 0, 0]);
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => g.lum[a] - g.lum[b]);
  const mean = (from: number, to: number): Lch => {
    const s = [0, 0, 0];
    for (let i = from; i < to; i++) for (let m = 0; m < 3; m++) s[m] += g.rgb[order[i] * 3 + m];
    const c = Math.max(1, to - from);
    return toLch(s[0] / c, s[1] / c, s[2] / c);
  };
  for (let k = 0; k < n; k++) {
    const [L, C, h] = toLch(g.rgb[k * 3], g.rgb[k * 3 + 1], g.rgb[k * 3 + 2]);
    if (C < 0.022 || L < 0.12) continue;
    const s = acc[Math.floor((((h / (Math.PI * 2)) % 1) + 1) * 24) % 24];
    const w = C;
    s[0] += w;
    s[1] += w * L;
    s[2] += w * C;
    s[3] += w * Math.cos(h);
    s[4] += w * Math.sin(h);
  }
  const hues = acc
    .filter((s) => s[0] > 0)
    .map((s): Pick => ({ share: s[0] / n, c: [s[1] / s[0], s[2] / s[0], Math.atan2(s[4], s[3])] }))
    .filter((p) => p.share > 0.00012);
  const tail = Math.max(1, Math.floor(n * 0.06));
  return { hues, dark: mean(0, tail), light: mean(n - tail, n) };
}

const clampTo = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The ten yarns of a cover, by slot, in OKLCh. */
export function dyeYarns(g: CoverGrid, dark: boolean): Lch[] {
  const { hues, dark: deep, light } = sectors(g);
  hues.sort((a, b) => b.share - a.share);
  const grey = hues.length === 0;
  const main: Lch = grey ? [0.5, 0.012, light[2]] : hues[0].c;
  const picked: Lch[] = [main];
  // The next hue: a rare one far from the rest beats a common one beside them.
  const next = (): Lch | null => {
    let best = 0;
    let out: Lch | null = null;
    for (const p of hues) {
      const away = Math.min(...picked.map((q) => hueGap(q[2], p.c[2])));
      if (away < 0.42) continue;
      const v = p.share ** 0.35 * away ** 0.8 * (0.03 + p.c[1]);
      if (v > best) {
        best = v;
        out = p.c;
      }
    }
    if (out) picked.push(out);
    return out;
  };
  const second = next();
  const accent = next();
  const third = next();
  const wool: Lch = [0, clampTo(light[1], 0.012, 0.04), light[1] > 0.012 ? light[2] : 1.35];
  const dye = (c: Lch | null, L: number, lo: number, hi: number, alt: Lch): Lch => {
    const s = c ?? alt;
    return [L, grey ? 0.012 : clampTo(s[1] * 1.12, lo, hi), s[2]];
  };
  // With no second hue, the seconds are the main one in other depths and a warm undyed wool.
  const shy: Lch = [0, 0.045, main[2]];
  const brown: Lch = [0, 0.045, 1.05];
  // A yellow dyed deep turns to olive mud, so it is kept lighter and leans to ochre.
  const gild = ([L, C, h]: Lch): Lch => {
    const k = clampTo(1 - Math.abs(h - 1.75) / 0.7, 0, 1);
    return [L + 0.17 * k, C * (1 + 0.15 * k), h - 0.38 * k];
  };
  const m = gild(dye(main, 0.47, 0.085, 0.16, main));
  const s = gild(dye(second, second ? 0.5 : 0.62, second ? 0.085 : 0.04, 0.16, shy));
  const a = dye(accent ?? second, 0.69, 0.1, 0.16, [0, 0.09, main[2]]);
  const t = dye(third, third ? 0.57 : 0.44, third ? 0.07 : 0.03, 0.13, brown);
  const gh = deep[1] > 0.012 ? deep[2] : main[2];
  const gc = grey ? 0.006 : 0.026;
  return dark
    ? [
        [0.2, gc, gh],
        [0.268, gc * 1.5, gh],
        [0.145, gc * 0.8, gh],
        m,
        [m[0] - 0.14, m[1] * 0.8, m[2]],
        s,
        [s[0] - 0.15, s[1] * 0.8, s[2]],
        a,
        [0.8, wool[1], wool[2]],
        t,
      ]
    : [
        [0.9, wool[1] * 0.6, wool[2]],
        [0.835, wool[1] * 0.9, wool[2]],
        [0.33, m[1] * 0.5, m[2]],
        [0.53, m[1], m[2]],
        [0.42, m[1] * 0.9, m[2]],
        [second ? 0.57 : 0.68, s[1], s[2]],
        [second ? 0.45 : 0.55, s[1] * 0.9, s[2]],
        [0.72, a[1], a[2]],
        [0.95, wool[1] * 0.5, wool[2]],
        [0.64, t[1], t[2]],
      ];
}

/** Every yarn in every dye lot as rgb triples, at (yarn * LOTS + lot) * 3. The grounds keep one lot. */
export function dyeLots(yarns: readonly Lch[]): Float32Array {
  const out = new Float32Array(yarns.length * LOTS * 3);
  const lift = [-0.095, -0.04, 0.012, 0.07];
  const rich = [0.72, 0.9, 1.05, 1.18];
  yarns.forEach(([L, C, h], y) => {
    for (let t = 0; t < LOTS; t++) {
      const flat = y <= YARN.outline;
      out.set(fromLch(flat ? [L, C, h] : [L + lift[t] * (y === YARN.wool ? 0.8 : 1), C * rich[t], h]), (y * LOTS + t) * 3);
    }
  });
  return out;
}
