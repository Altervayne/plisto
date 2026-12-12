// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { advance, laySand } from "./sim";
import { SOLID, WORD_MARGIN, createSand, fitSolids } from "./solids";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Sand } from "./solids";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function stageOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
}

const loud = (): VisualSignal => ({ ...restSignal(), bands: new Float32Array(24).fill(0.9), loudness: 0.9, level: 1, drive: 1 });

// A long two-line title beside the cover, and a lyric box across the middle of the stage.
const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];
const LYRICS: VisRect[] = [[650, 239, 440, 171], [240, 300, 800, 120]];

/** A loud passage of `secs` at 60 frames a second, a beat every half second. */
function play(S: Sand, secs: number) {
  const sig = loud();
  for (let i = 0; i < secs * 60; i++) advance(S, { ...sig, beat: i % 30 === 0 ? 1 : 0 }, 1 / 60, true);
}

/** Every grain's centre, in css px. */
function grains(S: Sand): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < S.rows; y++) {
    for (let x = 0; x < S.cols; x++) {
      const v = S.g[y * S.cols + x];
      if (v !== 0 && v !== SOLID) out.push([S.ox + (x + 0.5) * S.P, S.oy + (y + 0.5) * S.P]);
    }
  }
  return out;
}

/** The nearest a grain beside a rect comes to its side, among the grains level with it. */
function nearestBeside(S: Sand, r: VisRect): number {
  let best = Infinity;
  for (const [x, y] of grains(S)) {
    if (y < r[1] || y > r[1] + r[3]) continue;
    best = Math.min(best, Math.max(r[0] - x, x - r[0] - r[2]));
  }
  return best;
}

describe("Falling Sand solids", () => {
  it("keeps the solid margin clear beside the title in ambient with the cover centered", () => {
    expect(WORD_MARGIN).toBeGreaterThan(12);
    const st = stageOf("ambient-side");
    const S = createSand(room(st), true);
    laySand(S, loud());
    play(S, 4);
    const title = st.geo.hush[0];
    expect(nearestBeside(S, title)).toBeGreaterThanOrEqual(WORD_MARGIN);
  });

  it("keeps the margin round a long two-line title and a lyric box", () => {
    for (const hush of [LONG_TITLE, LYRICS]) {
      const st = stageOf("ambient-side", hush);
      const S = createSand(room(st), true);
      laySand(S, loud());
      play(S, 3);
      for (const r of st.geo.hush) expect(nearestBeside(S, r)).toBeGreaterThanOrEqual(WORD_MARGIN);
    }
  });

  it("pours off both ends of a centered cover as sandfalls", () => {
    const st = stageOf("ambient");
    const S = createSand(room(st), true);
    laySand(S, loud());
    play(S, 2);
    const [cx, cy, cw, ch] = st.geo.cover;
    const fall = (x0: number, x1: number) => grains(S).filter(([x, y]) => x > x0 && x < x1 && y > cy && y < cy + ch).length;
    expect(fall(cx - 40, cx)).toBeGreaterThan(10);
    expect(fall(cx + cw, cx + cw + 40)).toBeGreaterThan(10);
    expect(fall(cx + 10, cx + cw - 10)).toBe(0);
  });

  it("lays the same bed for the same layout", () => {
    const st = stageOf("player");
    const a = createSand(room(st), false);
    const b = createSand(room(st), false);
    laySand(a, loud());
    laySand(b, loud());
    expect(a.g).toEqual(b.g);
  });

  it("moves the solids in place on a new title and keeps the bed below", () => {
    const st = stageOf("ambient-side");
    const S = createSand(room(st), true);
    laySand(S, loud());
    const bed = S.g.slice((S.rows - 3) * S.cols);
    const moved = stageOf("ambient-side", [[650, 300, 440, 100]]);
    fitSolids(S, room(moved));
    expect(S.g.slice((S.rows - 3) * S.cols)).toEqual(bed);
    expect(nearestBeside(S, moved.geo.hush[0])).toBeGreaterThanOrEqual(WORD_MARGIN);
  });
});
