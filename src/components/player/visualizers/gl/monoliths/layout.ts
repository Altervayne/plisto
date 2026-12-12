/*
 * Where the Monoliths stand: the floor, the pill pitch and the rank width, read from the mock stage. The floor follows
 * the words: under a centered cover with a title wider than the cover the ranks share the cover's floor, and over a
 * lyric box they stand on a shelf along its top, so no pill stands in a line of text.
 */

// -- Local Imports --
import { clamp } from "../shared/lines";
import { stageBox } from "../shared/rings";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The most pills a side the front rank holds. */
export const MAX_PILLS = 40;

export interface MonoLayout {
  centered: boolean;
  // A centered cover in the Player's hero column: the flanks are narrow.
  narrow: boolean;
  // A lyric box across the stage leaves the ranks a low shelf.
  shelf: boolean;
  x0: number;
  x1: number;
  pitch: number;
  // The pill width.
  pw: number;
  // The column the cover stands in, or the middle of the stage.
  mid: number;
  // The distance from `mid` to the first pill's edge.
  gap: number;
  // The floor of the front rank.
  y0: number;
  // The lowest y a pill's reflection may reach.
  sill: number;
  maxH: number;
  // The pills a side, and the most of either.
  nL: number;
  nR: number;
  n: number;
  // How far up the floor the furthest rank climbs, and how far the ranks converge as they recede.
  rise: number;
  conv: number;
  hush: VisRect[];
}

export function layMonoliths(st: MockStage): MonoLayout {
  const F = stageBox(st);
  const hush = st.geo.hush;
  const tile = st.geo.tile;
  const centered = st.geo.place !== "corner";
  const narrow = centered && !!st.geo.mask;
  const inset = narrow ? 16 : st.geo.mask ? 30 : 54;
  const x0 = F.x0 + inset;
  const x1 = F.x1 - inset;
  const shelf = hush.some((r) => r[2] > F.w * 0.6 && r[1] + r[3] > (F.floor - 62) * 0.55);
  const pitch = narrow ? clamp((tile[0] - x0) / 6.25, 15, 30) : shelf ? clamp((x1 - x0) / 40, 16, 30) : clamp((x1 - x0) / 23, 24, 50);
  const pw = pitch * 0.6;
  const mid = centered ? tile[0] + tile[2] / 2 : (x0 + x1) / 2;

  let y0 = F.floor - 62;
  let sill = 1e9;
  for (const r of hush) {
    const box = r[2] > F.w * 0.6 && r[1] + r[3] > y0 * 0.55;
    const under = centered && r[1] >= tile[1] + tile[3] - 4 && r[0] < tile[0] - pitch * 0.4;
    if (r[1] >= y0) continue;
    if (box) {
      y0 = Math.min(y0, r[1] - 46);
      sill = Math.min(sill, r[1] - 30);
    } else if (under) {
      y0 = Math.min(y0, tile[1] + tile[3]);
      sill = Math.min(sill, r[1] - 6);
    }
  }
  const maxH = y0 - (shelf ? 24 : 50);
  const gap = centered ? tile[2] / 2 + pitch * 0.2 : -pitch * 0.5;
  const nL = Math.max(0, Math.floor((mid - gap - x0) / pitch));
  const nR = Math.max(0, Math.floor((x1 - mid - gap) / pitch));
  const n = Math.min(MAX_PILLS, Math.max(nL, nR, 2));
  const rise = Math.min(250, maxH * 0.42);
  const conv = centered ? 0.12 : 0.6;
  return { centered, narrow, shelf, x0, x1, pitch, pw, mid, gap, y0, sill, maxH, nL, nR, n, rise, conv, hush };
}

/** A pill height `h` at x, held short of words above it, softly so it still moves. */
export function fitHeight(L: MonoLayout, x: number, h: number): number {
  let cap = 1e9;
  for (const r of L.hush) {
    if (r[1] + r[3] < L.y0 - 60 && x > r[0] - L.pw && x < r[0] + r[2] + L.pw) cap = Math.min(cap, L.y0 - r[1] - r[3] - 34);
  }
  return cap > 1e8 ? h : cap * Math.tanh(h / cap);
}

/** Visits every pill of the rank furthest first: `k` places from the cover, the x it stands at, and its side. */
export function eachPill(L: MonoLayout, fn: (k: number, x: number, side: -1 | 1) => void) {
  for (let k = L.n - 1; k >= 0; k--) {
    if (k < L.nL) fn(k, L.mid - L.gap - L.pitch * (k + 0.5), -1);
    // Without the cover in the row both sides start on the middle pill: it is drawn once.
    if (k < L.nR && (L.centered || k > 0)) fn(k, L.mid + L.gap + L.pitch * (k + 0.5), 1);
  }
}
