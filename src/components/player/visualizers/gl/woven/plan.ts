/*
 * The plan of the great kilim on a stage: the thread size, the draft it is woven to, and how high the fell starts and
 * climbs. Thread sizes are whole backing pixels, so every thread is crisp. Pure.
 */

// -- Local Imports --
import { YARN } from "./dyes";

// -- Type Imports --
import type { DraftPlan } from "./draft";
import type { MockStage } from "../shared/mockStage";

export interface KilimPlan {
  // The backing size, and the backing pixels of a warp end and a row of weft.
  w: number;
  h: number;
  end: number;
  row: number;
  // Weft rows in one pass of the draft.
  rows: number;
  // Backing px of the first end, at or left of the stage edge.
  x0: number;
  // The fell when the cloth begins and where it stays once the cloth advances, in backing px from the top.
  start: number;
  top: number;
  // Where the cloth turns over the breast beam at the foot.
  beam: number;
  // The backing px of cloth under the stage foot that the turn over the beam brings into view.
  under: number;
  // Per end, the backing px from the top its warp thread stays bare of ink, under the words in the corner.
  plain: Uint16Array;
  draft: DraftPlan;
}

/** Whether the tile is the small one, sewn on, and the cloth is the picture. */
export const isPatch = (geo: MockStage["geo"]) => geo.place === "corner" || geo.tile[2] < 200;

const span = (rects: readonly (readonly number[])[]) => [Math.min(...rects.map((r) => r[0])), Math.max(...rects.map((r) => r[0] + r[2]))];

export function planKilim(s: MockStage): KilimPlan {
  const { geo, dpr } = s;
  const w = Math.round(s.w * dpr);
  const h = Math.round(s.h * dpr);
  const end = Math.max(3, Math.round(Math.min(9, Math.max(4, 5 * Math.sqrt(s.w / 1000))) * dpr));
  const row = Math.max(1, Math.round(end * 0.28));
  const rows = Math.max(2, Math.round((end * 1.2) / row));
  const ends = Math.ceil(w / end);
  const x0 = -Math.floor((ends * end - w) / 2);

  const { tile, cover } = geo;
  const corner = isPatch(geo);
  const foot = tile[1] + tile[3];
  // In the corner the title beside the tile rests on the bare warp above the cloth; other words need a stripe.
  const head = geo.hush.filter((r) => corner && r[1] < foot);
  const words = geo.hush.filter((r) => !head.includes(r) && r[2] > 1);

  let calm: [number, number] | null = null;
  if (words.length) {
    let [a, b] = span(words);
    a -= 22;
    b += 22;
    if (!corner && a < tile[0] + tile[2] && b > tile[0]) {
      a = Math.min(a, tile[0] - 38);
      b = Math.max(b, tile[0] + tile[2] + 38);
    }
    const q = (x: number) => Math.round((x * dpr - x0) / end);
    calm = [Math.max(Math.round(ends * 0.12), q(a)), Math.min(Math.round(ends * 0.88), q(b))];
  }

  const anchored = !corner || Math.abs(cover[0] - tile[0]) > 1;
  const ax = anchored ? cover[0] + cover[2] / 2 : s.w / 2;
  const top = corner ? Math.max(foot, ...head.map((r) => r[1] + r[3])) + 34 : s.h * 0.085;
  const below = words.length && words.every((r) => r[1] >= foot);
  const start = below ? Math.min(s.h * 0.62, Math.min(...words.map((r) => r[1])) - 30) : s.h * 0.62;
  const beam = geo.floor == null ? s.h - 60 : Math.min(s.h - 24, geo.floor - 16);

  // The thread ends are inked by hand, so the bare patch has a ragged foot, deepest over the words.
  const plain = new Uint16Array(ends);
  for (const r of head) {
    const a = ((r[0] - 10) * dpr - x0) / end;
    const b = ((r[0] + r[2] + 10) * dpr - x0) / end;
    for (let q = Math.max(0, Math.floor(a - 9)); q < Math.min(ends, b + 9); q++) {
      const out = Math.max(0, a - q, q - b) / 9;
      const ragged = ((q * 7919) % 23) / 23;
      plain[q] = Math.max(plain[q], Math.round((r[1] + r[3] + 8 + ragged * 22) * (1 - out * (0.45 + 0.5 * ragged)) * dpr));
    }
  }

  const widest = calm ? Math.max(calm[0], ends - calm[1]) : ends;
  const passes = widest > 84 ? 192 : widest > 60 ? 96 : 72;
  // The cloth is counted from the stage foot, so a great medallion lands on the frame's centre as it is first woven.
  const under = Math.ceil((s.h - beam) * dpr * 0.6) + row * rows;
  const cy = corner ? (top + s.h * 0.95) / 2 : tile[1] + tile[3] / 2;
  const centre = Math.round((h + under - cy * dpr) / (row * rows));
  return {
    w,
    h,
    end,
    row,
    rows,
    x0,
    start: Math.round(start * dpr),
    top: Math.round(top * dpr),
    beam: Math.round(beam * dpr),
    under,
    plain,
    draft: { bold: s.light ? YARN.mainDeep : YARN.wool, ends, passes, centre, axis: Math.round((ax * dpr - x0) / end - 0.5), calm },
  };
}
