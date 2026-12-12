// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { layHead, SPACING } from "./head";
import { CAP, createGrowth, stepGrowth } from "./motion";
import { createSeeds, placeSeeds } from "./seeds";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function roomOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  const st = mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
  return room(st);
}

const loud = (): VisualSignal => ({ ...restSignal(), bands: new Float32Array(24).fill(0.9), drive: 1.6, level: 1, loudness: 0.8, bass: 0.9, high: 0.2 });

// A long two-line title beside the cover, and a lyric box across the middle of the stage.
const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];
const LYRICS: VisRect[] = [[650, 239, 440, 171], [240, 300, 800, 120]];

const cases: [string, ReturnType<typeof roomOf>][] = [
  ...LAB_LAYOUT_IDS.map((id): [string, ReturnType<typeof roomOf>] => [id, roomOf(id)]),
  ["ambient-side long title", roomOf("ambient-side", LONG_TITLE)],
  ["ambient-side lyrics", roomOf("ambient-side", LYRICS)],
  ["ambient lyrics", roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, [240, 300, 800, 120]])],
];

const inside = (x: number, y: number, r: VisRect) => x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3];

function grown(L: ReturnType<typeof roomOf>) {
  const H = layHead(L);
  const S = createSeeds(H.total);
  const G = createGrowth();
  const s = loud();
  for (let i = 0; i < 120; i++) stepGrowth(G, s, true, true, 1 / 60);
  placeSeeds(S, H, G, s);
  return { H, S };
}

describe("placeSeeds", () => {
  it.each(cases)("draws no seed over the words, the tile or the cover face in %s", (_name, L) => {
    const { H, S } = grown(L);
    expect(S.count).toBeGreaterThan(0);
    for (let i = 0; i < S.count; i++) {
      if (SPACING * S.size[i] * S.share < 0.25) continue;
      const x = S.x[i];
      const y = S.y[i];
      for (const r of L.hush) expect(inside(x, y, r), `seed over words at ${x},${y}`).toBe(false);
      if (!L.center) expect(inside(x, y, L.tile), `seed over the tile at ${x},${y}`).toBe(false);
      if (H.cut) expect(inside(x, y, [H.cut[0], H.cut[1], H.cut[2] - H.cut[0], H.cut[3] - H.cut[1]]), `seed over the cover at ${x},${y}`).toBe(false);
    }
  });

  it.each(cases)("keeps the head's rim inside the stage in %s", (_name, L) => {
    const { H } = grown(L);
    expect(H.Rmax).toBeGreaterThan(H.r0);
    expect(H.total).toBeGreaterThan(0);
  });
});

describe("stepGrowth", () => {
  it("hands a beat to the next seed born, and no later one", () => {
    const G = createGrowth();
    const s = loud();
    stepGrowth(G, { ...s, beat: 1 }, true, true, 0.01);
    const born = G.lastBorn;
    for (let i = 0; i < 60; i++) stepGrowth(G, s, true, true, 1 / 60);
    expect(G.mark[(born + 1) % CAP]).toBeGreaterThan(0.4);
    expect(G.mark[(born + 2) % CAP]).toBe(0);
  });

  it("does not turn a beat into a mark when paused", () => {
    const G = createGrowth();
    stepGrowth(G, { ...loud(), beat: 1 }, false, false, 0.5);
    expect(G.waves.length).toBe(0);
  });
});
