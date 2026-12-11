/*
 * Light Cannons' roof and shafts, as geometry only: how thick the slab is, where each shaft is bored, and how far
 * its beam runs. A beam leans down the hall like a ray from one sun and stops short of any block of words, control
 * group, cover tile or queue card in its way, ending in a fade, so light never lies across the working parts.
 */

// -- Local Imports --
import { clamp, grow, meets } from "../shared/concrete";

// -- Type Imports --
import type { Guards } from "../shared/concrete";
import type { MockRgb } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Shaft {
  // Throat centre at the roof's top face, and at its underside.
  x: number;
  foot: number;
  // Half widths of the throat at the top and at the underside.
  wt: number;
  wb: number;
  lean: number;
  // First band and band count the shaft plays.
  band: number;
  nb: number;
  col: number[];
  // Eased strength, 0..1.
  v: number;
  // Where the beam stops: the floor, or the top of whatever is in its way.
  end: number;
}

// The top of the roof slab.
export const ROOF_TOP = 10;

// Shortest beam worth a shaft, in px.
const MIN_BEAM = 44;

// The lean of each shaft: nearly alike, so the beams fall side by side and never cross.
const LEANS = [0.5, 0.42, 0.56, 0.46, 0.4, 0.52, 0.44];
const THROATS = [9, 22, 12, 30, 10, 18, 14];

/** The slab's thickness. Its underside never runs through a line of words: it thickens or thins to miss it. */
export function slabOf(G: Guards, H: number): number {
  const y0 = ROOF_TOP;
  let slab = clamp(H * 0.15, 74, 124);
  for (const q of G.text) {
    if (y0 + slab > q[1] - 10 && y0 + slab < q[1] + q[3] + 10) slab = q[1] - 14 - y0 > 56 ? q[1] - 14 - y0 : q[1] + q[3] + 12 - y0;
  }
  return slab;
}

/** A beam's centre x at depth y, given the roof's underside at yS. */
export const beamX = (s: Shaft, yS: number, y: number) => s.foot + s.lean * (y - yS);

/** A beam's half width at depth y. */
export const beamW = (s: Shaft, yS: number, y: number) => s.wb * 0.86 + (y - yS) * 0.035;

/** The y where a beam from yS first meets one of `rects`, or `floor` when it runs clear. */
export function beamEnd(s: Shaft, yS: number, floor: number, rects: VisRect[]): number {
  for (let y = yS; y < floor; y += 2) {
    const x0 = beamX(s, yS, y) - beamW(s, yS, y);
    const x1 = beamX(s, yS, y) + beamW(s, yS, y);
    for (const r of rects) {
      if (y >= r[1] && y <= r[1] + r[3] && x1 > r[0] && x0 < r[0] + r[2]) return y;
    }
  }
  return floor;
}

/** The rects a beam must stop short of. */
export const keepOut = (G: Guards): VisRect[] => G.all.map((q) => grow(q, 12));

// The closest two shafts may stand, as a share of their spacing across the whole roof.
const CROWD = 0.6;

// How far a shaft box reaches either side of its centre line, for sizing the stretches the roof leaves free.
const REACH = 50;

/** The stretches of [lo, hi] left once the x ranges of `blocked` are cut out, widened by `pad` each side. */
function freeSpans(lo: number, hi: number, blocked: VisRect[], pad: number): [number, number][] {
  const spans: [number, number][] = [[lo, hi]];
  for (const q of blocked.slice().sort((a, b) => a[0] - b[0])) {
    const cut0 = q[0] - pad;
    const cut1 = q[0] + q[2] + pad;
    const last = spans[spans.length - 1];
    if (cut1 <= last[0] || cut0 >= last[1]) continue;
    spans.pop();
    if (cut0 > last[0]) spans.push([last[0], cut0]);
    if (cut1 < last[1]) spans.push([cut1, last[1]]);
  }
  return spans;
}

/** The point a fraction `u` of the way along the spans taken end to end. */
function alongSpans(spans: [number, number][], u: number): number {
  let left = u * spans.reduce((a, q) => a + q[1] - q[0], 0);
  for (const q of spans) {
    if (left <= q[1] - q[0]) return q[0] + left;
    left -= q[1] - q[0];
  }
  return spans[spans.length - 1][1];
}

/**
 * The shafts, spread across the stretches of roof the cover tile, the words and the queue leave free. `r` is the
 * seeded stream that varies each throat. A shaft whose beam would be shorter than `MIN_BEAM` is left out.
 */
export function layoutShafts(G: Guards, W: number, slab: number, floor: number, amb: boolean, palette: MockRgb[], r: () => number): Shaft[] {
  const n = amb ? 7 : 6;
  const yS = ROOF_TOP + slab;
  const over = G.text.concat([G.art]).map((q) => grow(q, 14)).concat(G.queue ? [G.queue] : []);
  const stop = keepOut(G);
  const span = (G.queue ? G.queue[0] : W) - 30;
  const free = freeSpans(40, span - 20, over.filter((q) => q[1] < yS && q[1] + q[3] > ROOF_TOP), REACH);
  const shafts: Shaft[] = [];
  // Fewer shafts where the free roof is short, so none crowd closer than the full roof would space them.
  const room = free.reduce((a, q) => a + q[1] - q[0], 0);
  const count = Math.min(n, Math.floor(room / (((span - 60) / n) * CROWD)));
  for (let i = 0; i < count; i++) {
    const lean = LEANS[i];
    const x = alongSpans(free, (i + 0.5) / count) - lean * slab * 0.5;
    const wt = THROATS[i] + r() * 4;
    const wb = wt + 8 + r() * 8;
    const foot = x + lean * slab;
    const box: VisRect = [Math.min(x, foot) - wb, ROOF_TOP, Math.abs(foot - x) + wb * 2, slab];
    if (over.some((q) => meets(box, q))) continue;
    const s: Shaft = { x, foot, wt, wb, lean, band: Math.floor((i / count) * 24), nb: Math.ceil(24 / count), col: i % 4 === 3 ? [250, 246, 236] : palette[i % 3], v: 0, end: floor };
    s.end = beamEnd(s, yS, floor, stop);
    if (s.end - yS >= MIN_BEAM) shafts.push(s);
  }
  return shafts;
}
