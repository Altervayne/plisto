/*
 * Chart's layout: where the band of chart paper runs, which side the recorder stands on, and where each pen's lane
 * lies. In the Player the paper takes the whole panel, top to seek bar, behind the cover and the queue, with the
 * recorder at the left edge. In ambient it runs level with the cover, and the recorder goes on the side whose
 * writing line has the longer clear run. Under a corner tile the paper starts below the tile and its words.
 */

// -- Local Imports --
import { analogFrame } from "../shared/analog";
import { clamp } from "../shared/lines";
import { quietRects } from "../shared/rings";

// -- Type Imports --
import type { MockGeo, MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export const LANES = 4;

export interface ChartLayout {
  // The paper takes the whole panel.
  wide: boolean;
  corner: boolean;
  // The geometry the closing rest reads: a small tile beside its words rests with them as one, as in the corner.
  geo: MockGeo;
  // The paper band's top and bottom, and its span from the pens to the roller.
  top: number;
  bot: number;
  pxa: number;
  pxb: number;
  // 1 when the paper runs right from the pens, -1 when it runs left.
  dir: 1 | -1;
  penX: number;
  far: number;
  // The pen arms' length, and the height the pivots sit at.
  armR: number;
  yc0: number;
  // The recorder case, and the x of the pen motors on its paper edge.
  box: VisRect;
  mx: number;
  // A lane's height.
  lh: number;
  // The width of the stage the paper spans.
  span: number;
  // Each pen's travel in pen units, so its tip stays inside the paper's edges.
  stops: [number, number][];
}

/** The y of lane k's centre line. */
export const laneY = (L: Pick<ChartLayout, "top" | "lh">, k: number) => L.top + 18 + (k + 0.5) * L.lh;

// How far inside the paper's top and bottom edges a pen tip stops.
const EDGE = 10;

/**
 * True when a centered cover has its words right beside it, as a small tile in the stage's corner does. The tile
 * then joins its words as one stop, the way the corner place joins them.
 */
function tileBesideWords(g: MockGeo): boolean {
  const t = g.tile;
  return g.place !== "corner" && g.hush.some((r) => r[0] > t[0] && r[0] - (t[0] + t[2]) < 48 && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
}

/** The clear run from x along the band [y0, y1], going dir, before a rect stops it. */
function clearRun(x: number, dir: number, y0: number, y1: number, rects: readonly VisRect[], limit: number): number {
  let best = limit;
  for (const r of rects) {
    if (r[1] > y1 || r[1] + r[3] < y0) continue;
    const d = dir > 0 ? r[0] - x : x - (r[0] + r[2]);
    if (d >= 0 && d < best) best = d;
  }
  return best;
}

export function layChart(st: MockStage): ChartLayout {
  const F = analogFrame(st);
  const g0 = st.geo;
  const corner = g0.place === "corner" || tileBesideWords(g0);
  const geo: MockGeo = corner && g0.place !== "corner" ? { ...g0, place: "corner" } : g0;
  const A = geo.cover;
  const wide = st.layout === "player";
  const G = wide ? { x0: 0, x1: st.w, w: st.w } : F;
  const under = Math.max(F.floor * 0.3, ...quietRects(geo).map((r) => r[1] + r[3] + 24));
  const top = corner ? under : wide ? 34 : Math.max(16, A[1] - 34);
  const bot = corner ? F.floor - 30 : wide ? F.floor - 34 : Math.min(F.floor - 20, A[1] + A[3] + 34);
  const hw = clamp(G.w * 0.11, 96, 150);
  const rects = corner ? [] : [A, ...geo.hush];
  const runL = clearRun(G.x0 + hw + 24, 1, top, bot, rects, G.w);
  const runR = clearRun(G.x1 - hw - 24, -1, top, bot, rects, G.w);
  const dir: 1 | -1 = wide || runR <= runL + 20 ? 1 : -1;
  const penX = dir > 0 ? G.x0 + hw + 24 : G.x1 - hw - 24;
  const far = dir > 0 ? G.x1 - 18 : G.x0 + 18;
  const bx = dir > 0 ? G.x0 + 4 : penX + 26;
  const bw = hw - 6;
  const lh = (bot - top - 30) / LANES;
  const stops = Array.from({ length: LANES }, (_, k): [number, number] => {
    const y = laneY({ top, lh }, k);
    return [Math.max(-0.15, 0.5 - (bot - EDGE - y) / (1.5 * lh)), Math.min(1.15, 0.5 + (y - top - EDGE) / (1.5 * lh))];
  });
  return {
    wide,
    corner,
    geo,
    top,
    bot,
    pxa: Math.min(penX, far),
    pxb: Math.max(penX, far),
    dir,
    penX,
    far,
    armR: (bot - top) * 0.95,
    yc0: (top + bot) / 2,
    box: [bx, top - 26, bw, bot - top + 52],
    mx: dir > 0 ? bx + bw - 22 : bx + 22,
    lh,
    span: G.w,
    stops,
  };
}
