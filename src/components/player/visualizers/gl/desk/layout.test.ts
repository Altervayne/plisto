// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { GUTTER, bankRuns, layDesk } from "./layout";
import { fitGeometry } from "../renderer";
import { mockStage } from "../shared/mockStage";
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

describe("layDesk", () => {
  for (const id of LAB_LAYOUT_IDS) {
    it(`lays the strips inside the stage and off a centered cover on ${id}`, () => {
      const st = stageOf(id);
      const L = layDesk(st);
      expect(layDesk(st)).toEqual(L);
      expect(L.cols.length).toBeGreaterThan(0);
      const { F } = L;
      expect(L.master.x + L.master.w).toBeCloseTo(F.x1, 6);
      const cv = st.geo.cover;
      for (const s of L.cols) {
        expect(s.x).toBeGreaterThanOrEqual(F.x0 - 1e-6);
        expect(s.x + s.w).toBeLessThanOrEqual(L.master.x + 1e-6);
        if (L.gap) expect(s.x + s.w <= cv[0] + 1e-6 || s.x >= cv[0] + cv[2] - 1e-6).toBe(true);
      }
      expect(L.cols[0].bi).toBe(0);
      if (L.cols.length > 1) expect(L.cols[L.cols.length - 1].bi).toBeCloseTo(23, 6);
    });
  }

  it("gives the Player compact strips either side of the cover", () => {
    const L = layDesk(stageOf("player"));
    const wide = layDesk(stageOf("ambient"));
    expect(L.cols.length).toBeGreaterThanOrEqual(6);
    expect(L.cols[0].w).toBeLessThan(wide.cols[0].w);
    expect(L.gap).not.toBeNull();
  });

  it("keeps the centre section for a full cover and runs the strips under a corner-sized one", () => {
    for (const id of ["player", "ambient", "ambient-side"] as const) expect(layDesk(stageOf(id)).gap).not.toBeNull();
    const L = layDesk(stageOf("ambient-corner"));
    expect(L.gap).toBeNull();
    expect(L.cols[0].x).toBe(L.F.x0);
    expect(L.cols).toEqual(layDesk(stageOf("ambient-anchor")).cols);
  });

  it("puts a gutter between banks of four and splits a bank at the centre section", () => {
    const L = layDesk(stageOf("ambient"));
    const banks = new Set(L.cols.map((s) => s.bank));
    expect(L.gutters.length).toBeGreaterThan(0);
    for (const [gx, gw] of L.gutters) {
      expect(gw).toBe(GUTTER);
      const i = L.cols.findIndex((s) => Math.abs(s.x - (gx + gw)) < 1e-6);
      expect(i % 4).toBe(0);
    }
    const runs = bankRuns(L.cols);
    expect(runs.length).toBeGreaterThanOrEqual(banks.size);
    for (const run of runs) expect(new Set(run.map((s) => s.bank)).size).toBe(1);
  });
});
