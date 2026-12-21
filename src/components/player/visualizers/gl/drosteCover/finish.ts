/*
 * The two finishes of the moulding, taken from the cover: a deep stain in its most present colour, and a metal leaf
 * leaning toward its liveliest warm colour. A cover with no colour gets an ebony stain and plain gold.
 */

// -- Type Imports --
import type { CoverGrid } from "../shared/coverPlay";

export type Rgb = [number, number, number];

export interface Finish {
  // Both 0..1.
  stain: Rgb;
  leaf: Rgb;
}

const GOLD: Rgb = [0.93, 0.72, 0.42];
const EBONY: Rgb = [0.13, 0.12, 0.13];
const HUES = 12;

const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function atLuma(c: Rgb, want: number): Rgb {
  const l = Math.max(luma(c), 0.02);
  return c.map((v) => Math.min(1, (v * want) / l)) as Rgb;
}

/** The mean colour of the hue bin that weighs most, with how much of the cover it speaks for. */
function strongest(g: CoverGrid, weigh: (chroma: number, lum: number, warmth: number) => number): { rgb: Rgb; share: number } {
  const bins = Array.from({ length: HUES }, () => [0, 0, 0, 0]);
  const n = g.lum.length;
  for (let i = 0; i < n; i++) {
    const r = g.rgb[i * 3] / 255;
    const gr = g.rgb[i * 3 + 1] / 255;
    const b = g.rgb[i * 3 + 2] / 255;
    const w = weigh(Math.max(r, gr, b) - Math.min(r, gr, b), g.lum[i], Math.max(0, r - gr * 0.6 - b * 0.4));
    const turn = Math.atan2(Math.sqrt(3) * (gr - b), 2 * r - gr - b) / (2 * Math.PI) + 1;
    const bin = bins[Math.floor(turn * HUES) % HUES];
    bin[0] += r * w;
    bin[1] += gr * w;
    bin[2] += b * w;
    bin[3] += w;
  }
  const top = bins.reduce((a, b) => (b[3] > a[3] ? b : a));
  const w = Math.max(top[3], 1e-6);
  return { rgb: [top[0] / w, top[1] / w, top[2] / w], share: top[3] / n };
}

export function finishFor(g: CoverGrid): Finish {
  const deep = strongest(g, (c) => c);
  const live = strongest(g, (c, l, warmth) => c * l * warmth * 2);
  const mix = (a: Rgb, b: Rgb, k: number) => a.map((v, i) => v + (b[i] - v) * k) as Rgb;
  const stained = Math.min(1, deep.share * 12);
  const tinted = Math.min(1, live.share * 40) * 0.42;
  return {
    stain: mix(EBONY, atLuma(deep.rgb, 0.17), stained),
    leaf: atLuma(mix(GOLD, atLuma(live.rgb, 0.7), tinted), 0.72),
  };
}
