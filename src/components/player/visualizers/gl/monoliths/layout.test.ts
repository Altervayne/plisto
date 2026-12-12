// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { MAX_PILLS, eachPill, fitHeight, layMonoliths } from "./layout";
import { fitGeometry } from "../renderer";
import { mockStage } from "../shared/mockStage";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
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

// A long two-line title beside the cover, and a lyric box across the middle of the stage.
const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];
const LYRICS: VisRect[] = [[650, 239, 440, 171], [240, 300, 800, 120]];

describe("layMonoliths", () => {
  it("stands slim pills, the same number a side, beside a centered cover in the Player's hero column", () => {
    const L = layMonoliths(stageOf("player"));
    expect(L.centered).toBe(true);
    expect(L.narrow).toBe(true);
    expect(L.nL).toBeGreaterThanOrEqual(5);
    expect(L.nL).toBeLessThanOrEqual(6);
    expect(L.nR).toBe(L.nL);
    expect(L.pitch).toBeLessThanOrEqual(30);
  });

  it("keeps every pill off the cover tile and inside the box in every lab layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const L = layMonoliths(st);
      const tile = st.geo.tile;
      expect(L.n, id).toBeLessThanOrEqual(MAX_PILLS);
      eachPill(L, (_, x) => {
        expect(x - L.pw / 2, id).toBeGreaterThanOrEqual(L.x0 - 1);
        expect(x + L.pw / 2, id).toBeLessThanOrEqual(L.x1 + 1);
        if (L.centered) expect(x < tile[0] - L.pw / 2 + 1 || x > tile[0] + tile[2] + L.pw / 2 - 1, id).toBe(true);
      });
    }
  });

  it("stands the front rank above the controls and clear of the words in every lab layout", () => {
    const cases: [string, ReturnType<typeof stageOf>][] = [
      ...LAB_LAYOUT_IDS.map((id): [string, ReturnType<typeof stageOf>] => [id, stageOf(id)]),
      ["ambient-side long title", stageOf("ambient-side", LONG_TITLE)],
      ["player long title", stageOf("player", LONG_TITLE)],
      ["ambient-side lyrics", stageOf("ambient-side", LYRICS)],
      ["player lyrics", stageOf("player", LYRICS)],
    ];
    for (const [name, st] of cases) {
      const L = layMonoliths(st);
      const floor = st.geo.floor ?? st.h;
      expect(L.y0, name).toBeLessThan(floor);
      for (const r of st.geo.hush) {
        // A block the ranks stand on a shelf above, or beside, is not stood in.
        if (r[1] >= L.y0) continue;
        eachPill(L, (k, x) => {
          const top = L.y0 - fitHeight(L, x, L.maxH);
          const inX = x + L.pw / 2 > r[0] && x - L.pw / 2 < r[0] + r[2];
          if (inX && r[1] + r[3] <= L.y0 - 60) expect(top, `${name} pill ${k}`).toBeGreaterThanOrEqual(r[1] + r[3] - 1);
        });
      }
    }
  });

  it("puts the ranks on a shelf along the top of a lyric box", () => {
    const plain = layMonoliths(stageOf("ambient-side"));
    const box = layMonoliths(stageOf("ambient-side", LYRICS));
    expect(box.shelf).toBe(true);
    expect(box.y0).toBeLessThan(plain.y0);
  });
});

describe("fitHeight", () => {
  it("leaves a pill with nothing above it as tall as asked and holds one under words short of them", () => {
    const L = layMonoliths(stageOf("ambient-side"));
    expect(fitHeight({ ...L, hush: [] }, 100, 200)).toBe(200);
    const held = fitHeight({ ...L, hush: [[90, 40, 200, 40]] }, 100, 10000);
    expect(held).toBeLessThanOrEqual(L.y0 - 80 - 34);
  });
});
