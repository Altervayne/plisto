// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { hues, layoutKey, solids, solidsKey } from "./dots";
import { room } from "./lines";
import { mockStage } from "./mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { MockRgb } from "./mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function stageOf(id: LabLayoutId, hush?: VisRect[], light = false) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
}

const luma = (c: MockRgb) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

describe("hues", () => {
  const palette: MockRgb[] = [[230, 128, 90], [20, 40, 120], [250, 250, 245]];

  it("lifts every colour to burn on the dark ground and deepens it to print on the light one", () => {
    for (const c of hues(palette, false)) expect(luma(c)).toBeGreaterThan(120);
    for (const c of hues(palette, true)) expect(luma(c)).toBeLessThan(100);
  });

  it("keeps the leading channel of each colour", () => {
    const out = hues(palette, false);
    expect(out[0][0]).toBeGreaterThan(out[0][2]);
    expect(out[1][2]).toBeGreaterThan(out[1][0]);
    for (const c of out) for (const v of c) expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe("solids", () => {
  it("is the cover and the words grown by the margin when centered, the tile in the corner place", () => {
    const L = room(stageOf("ambient-side"));
    expect(solids(L, 24, 9)).toEqual([[167, 122, 406, 406], [626, 230, 488, 189]]);
    const corner = room(stageOf("ambient-anchor"));
    expect(solids(corner)[0]).toEqual([43, 40, 114, 114]);
  });
});

describe("layoutKey and solidsKey", () => {
  it("keep the layout over a new title and move the solids", () => {
    const a = stageOf("ambient-side");
    const b = stageOf("ambient-side", [[650, 200, 440, 260]]);
    expect(layoutKey(b)).toBe(layoutKey(a));
    expect(solidsKey(b)).not.toBe(solidsKey(a));
  });

  it("start a new layout on a new place, stage or count of word blocks, never on the theme", () => {
    const a = stageOf("ambient-side");
    expect(layoutKey(stageOf("ambient-anchor"))).not.toBe(layoutKey(a));
    expect(layoutKey(stageOf("player"))).not.toBe(layoutKey(a));
    expect(layoutKey(stageOf("ambient-side", [[650, 239, 440, 171], [240, 300, 800, 120]]))).not.toBe(layoutKey(a));
    expect(layoutKey(stageOf("ambient-side", undefined, true))).toBe(layoutKey(a));
  });
});
