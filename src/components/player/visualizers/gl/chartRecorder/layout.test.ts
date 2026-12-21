// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { layChart } from "./layout";
import { fitGeometry } from "../renderer";
import { mockStage } from "../shared/mockStage";
import { quietRects } from "../shared/rings";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function stageOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
}

describe("layChart", () => {
  for (const id of LAB_LAYOUT_IDS) {
    it(`keeps the paper and the recorder on the stage on ${id}`, () => {
      const st = stageOf(id);
      const L = layChart(st);
      expect(layChart(st)).toEqual(L);
      expect(L.pxa).toBeGreaterThanOrEqual(0);
      expect(L.pxb).toBeLessThanOrEqual(st.w);
      expect(L.bot - L.top).toBeGreaterThan(80);
      expect(L.box[0]).toBeGreaterThanOrEqual(0);
      expect(L.box[0] + L.box[2]).toBeLessThanOrEqual(st.w);
    });
  }

  it("runs the paper across the whole Player panel from the left edge", () => {
    const st = stageOf("player");
    const L = layChart(st);
    expect(L.wide).toBe(true);
    expect(L.dir).toBe(1);
    expect(L.far).toBeCloseTo(st.w - 18, 6);
    expect(L.top).toBe(34);
  });

  it("starts the paper below a small tile and its words", () => {
    for (const id of ["ambient-corner", "player-corner"] as const) {
      const st = stageOf(id);
      const L = layChart(st);
      expect(L.corner).toBe(true);
      for (const r of quietRects(L.geo)) expect(L.top).toBeGreaterThanOrEqual(r[1] + r[3]);
    }
  });
});
