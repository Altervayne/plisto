/*
 * The pieces of the cover the scope's facets look at: a few spots with colour in them, far apart in colour and clear
 * of lettering, and the exposure that brings them to one strength on any cover. Picked once per cover.
 */

// -- Local Imports --
import { boxBlur, letterAt } from "../shared/coverPlay";

// -- Type Imports --
import type { CoverGrid, Lettering } from "../shared/coverPlay";

export const SPOTS = 4;
/** How far a facet sees round its spot on each axis, in cover widths. */
export const REACH = 0.18;

export interface Spots {
  // Centres in cover units from the top left, x y each.
  at: Float32Array;
  // What the pieces' light is multiplied by.
  gain: number;
}

const TARGET = 0.5;

/** The word ground on a grid, 0..1: the lettering field plus the hairline labels it is too coarse for. */
function wordField(fine: CoverGrid, lt: Lettering): Float32Array {
  const F = fine.cols;
  const w = new Float32Array(F * F);
  for (let j = 1; j < F - 1; j++) {
    for (let i = 1; i < F - 1; i++) {
      const k = j * F + i;
      const n = fine.norm;
      const line = Math.abs(4 * n[k] - n[k - 1] - n[k + 1] - n[k - F] - n[k + F]) > 0.6 ? 0.5 : 0;
      w[k] = Math.min(1, letterAt(lt.zone, (i + 0.5) / F, (j + 0.5) / F) + line);
    }
  }
  return w;
}

/** Picks the spots from the cover at 96 px (`g`) and the same grid's lettering. */
export function pickSpots(g: CoverGrid, lt: Lettering): Spots {
  const G = g.cols;
  const r = Math.round(REACH * G);
  const words = boxBlur(wordField(g, lt), G, r);
  const ch = [0, 1, 2].map((q) => {
    const v = new Float32Array(G * G);
    for (let k = 0; k < G * G; k++) v[k] = g.rgb[k * 3 + q] / 255;
    return v;
  });
  const mean = ch.map((v) => boxBlur(v, G, r));
  const sq = ch.map((v) => boxBlur(v.map((x) => x * x), G, r));
  const spread = (k: number) => Math.sqrt(Math.max(0, sq[0][k] + sq[1][k] + sq[2][k] - mean[0][k] ** 2 - mean[1][k] ** 2 - mean[2][k] ** 2));
  const at = new Float32Array(SPOTS * 2);
  const taken: number[] = [];
  let lum = 0;
  for (let n = 0; n < SPOTS; n++) {
    let best = Math.floor(G / 2) * (G + 1);
    let top = -1e9;
    for (let j = r; j < G - r; j += 3) {
      for (let i = r; i < G - r; i += 3) {
        const k = j * G + i;
        let apart = 0.5;
        for (const t of taken) {
          const col = Math.hypot(mean[0][k] - mean[0][t], mean[1][k] - mean[1][t], mean[2][k] - mean[2][t]);
          const far = Math.hypot(i - (t % G), j - Math.floor(t / G)) / G;
          apart = Math.min(apart, col + 0.35 * Math.min(0.5, far));
        }
        const chroma = Math.max(mean[0][k], mean[1][k], mean[2][k]) - Math.min(mean[0][k], mean[1][k], mean[2][k]);
        const score = 1.2 * spread(k) + 1.1 * apart + 0.3 * chroma - 14 * words[k];
        if (score > top) {
          top = score;
          best = k;
        }
      }
    }
    taken.push(best);
    at[n * 2] = ((best % G) + 0.5) / G;
    at[n * 2 + 1] = (Math.floor(best / G) + 0.5) / G;
    lum += (0.2126 * mean[0][best] + 0.7152 * mean[1][best] + 0.0722 * mean[2][best]) / SPOTS;
  }
  return { at, gain: Math.min(2.2, Math.max(0.72, TARGET / Math.max(0.05, lum))) };
}
