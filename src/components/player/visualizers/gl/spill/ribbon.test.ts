// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { RIBBON_STEP, laySpill } from "./ribbon";
import { fitGeometry } from "../renderer";
import { analogFrame } from "../shared/analog";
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

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe("laySpill", () => {
  for (const id of LAB_LAYOUT_IDS) {
    it(`grows the same ribbon twice and keeps it in the stage on ${id}`, () => {
      const st = stageOf(id);
      const a = laySpill(st);
      expect(laySpill(st)).toEqual(a);
      const F = analogFrame(st);
      expect(a.pts.length).toBeGreaterThan(100);
      for (const p of a.pts) {
        expect(p.x).toBeGreaterThan(F.x0 + 8 - 1e-6);
        expect(p.x).toBeLessThan(F.x1 - 8 + 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(2);
        expect(p.y).toBeLessThanOrEqual(F.floor - 12);
      }
    });

    it(`keeps the pencil's end inside the stage on ${id}`, () => {
      const { cas, lean } = laySpill(stageOf(id));
      expect(cas[1] + cas[3] * 0.44 - Math.cos(lean) * cas[3] * 1.05).toBeGreaterThan(6);
      expect(Math.abs(lean)).toBeLessThanOrEqual(0.7);
      expect(cas[1]).toBeGreaterThanOrEqual(24);
    });

    it(`never bends tighter than about three widths on ${id}`, () => {
      const { pts, hw } = laySpill(stageOf(id));
      const kMax = 1 / (hw * 3.2);
      for (let i = 2; i < pts.length; i++) {
        const h0 = Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x);
        const h1 = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
        expect(Math.abs(turn(h1 - h0))).toBeLessThanOrEqual(kMax * RIBBON_STEP + 1e-6);
      }
    });
  }

  it("seats the cassette low in the hero column of the centered Player", () => {
    const st = stageOf("player");
    const { cas } = laySpill(st);
    const F = analogFrame(st);
    expect(cas[0]).toBeGreaterThanOrEqual(F.x0);
    expect(cas[0] + cas[2]).toBeLessThanOrEqual(F.x1);
    expect(cas[1] + cas[3] / 2).toBeGreaterThan(st.h / 2);
  });
});
