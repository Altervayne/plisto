/*
 * The window Cover Kaleidoscope folds its rosette from, picked once per cover: a centre on the cover and the
 * direction its first wedge looks. The rosette is made of that one wedge, so the wedge is scored for colour spread
 * against sharp detail; and since the rings show the whole disc round the centre, lettering anywhere in that disc
 * rules a window out, so words are never what gets mirrored.
 */

// -- Local Imports --
import { letterAt } from "../shared/coverPlay";
import { TAU } from "../shared/lines";

// -- Type Imports --
import type { CoverGrid, Lettering } from "../shared/coverPlay";

/** The mirror count: the rosette has 2 x FOLDS wedges. */
export const FOLDS = 8;
/** One wedge's angle. */
export const HALF = Math.PI / FOLDS;
/** The folded view's reach on the cover, as a radius in cover units: the tile corner lands on it. */
export const WIN = 0.36;

/** A window: its centre in cover units, top-left origin, and the first wedge's direction. */
export type KaleidoWindow = [number, number, number];

/**
 * Picks the window from the cover at 96 px (`g`) and 192 px (`fine`, whose one-cell strokes catch the small labels
 * the lettering field is too coarse for).
 */
export function pickWindow(g: CoverGrid, fine: CoverGrid, lt: Lettering): KaleidoWindow {
  const G = g.cols;
  const F = fine.cols;
  const R = WIN * G;
  const wordsAt = (uu: number, vv: number) => {
    if (uu < 0 || vv < 0 || uu > 1 || vv > 1) return 0;
    let w = letterAt(lt.zone, uu, vv);
    const fi = Math.round(uu * F);
    const fj = Math.round(vv * F);
    if (fi > 0 && fj > 0 && fi < F - 1 && fj < F - 1) {
      const k = fj * F + fi;
      const n = fine.norm;
      if (Math.abs(4 * n[k] - n[k - 1] - n[k + 1] - n[k - F] - n[k + F]) > 0.6) w += 1;
    }
    return w;
  };
  let best: KaleidoWindow = [0.5, 0.5, 0];
  let top = -1e9;
  for (let v = WIN; v <= 1 - WIN + 1e-3; v += 0.04) {
    for (let u = WIN; u <= 1 - WIN + 1e-3; u += 0.04) {
      let disc = 0;
      let dn = 0;
      for (let ri = 1; ri <= 12; ri++) {
        for (let ai = 0; ai < 32; ai++) {
          const rr = (WIN * 1.15 * ri) / 12;
          const an = (ai * TAU) / 32;
          disc += wordsAt(u + Math.cos(an) * rr, v + Math.sin(an) * rr);
          dn++;
        }
      }
      disc /= dn;
      const lean = 0.1 * Math.hypot(u - 0.5, v - 0.5);
      // The spread is under 1, so a window this wordy cannot win in any direction.
      if (1 - lean - 8 * disc <= top) continue;
      for (let d = 0; d < 24; d++) {
        const dir = (d * TAU) / 24;
        let n = 0;
        const s = [0, 0, 0];
        let s2 = 0;
        let sharp = 0;
        for (let ri = 1; ri <= 10; ri++) {
          for (let ai = 0; ai < 4; ai++) {
            const rr = (R * ri) / 10;
            const an = dir + ((ai + 0.5) * HALF) / 4;
            const i = Math.round(u * G + Math.cos(an) * rr);
            const j = Math.round(v * G + Math.sin(an) * rr);
            if (i < 1 || j < 1 || i >= G - 1 || j >= G - 1) continue;
            const k = j * G + i;
            for (let q = 0; q < 3; q++) {
              s[q] += g.rgb[k * 3 + q];
              s2 += g.rgb[k * 3 + q] ** 2;
            }
            if (Math.abs(4 * g.lum[k] - g.lum[k - 1] - g.lum[k + 1] - g.lum[k - G] - g.lum[k + G]) > 0.35) sharp++;
            n++;
          }
        }
        if (!n) continue;
        const spread = Math.sqrt(Math.max(0, s2 / n - (s[0] ** 2 + s[1] ** 2 + s[2] ** 2) / (n * n))) / 255;
        const clean = spread - (0.4 * sharp) / n - lean - 8 * disc;
        // Words only take from the score, so they are read where the art alone could win.
        if (clean <= top) continue;
        let words = 0;
        let wn = 0;
        // Words anywhere the view can reach, out past the rim the window wanders over.
        for (let ri = 1; ri <= 13; ri++) {
          for (let ai = 0; ai < 5; ai++) {
            const rr = (R * ri) / 10;
            const an = dir + (ai * HALF) / 4;
            words += wordsAt(u + (Math.cos(an) * rr) / G, v + (Math.sin(an) * rr) / G);
            wn++;
          }
        }
        const score = clean - (12 * words) / wn;
        if (score > top) {
          top = score;
          best = [u, v, dir];
        }
      }
    }
  }
  return best;
}
