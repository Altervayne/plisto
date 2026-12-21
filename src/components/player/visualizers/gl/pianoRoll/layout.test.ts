// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { COLS, layRoll, rollStage } from "./layout";
import { fitGeometry } from "../renderer";
import { blocked, inside } from "../shared/analog";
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

describe("layRoll", () => {
  for (const id of LAB_LAYOUT_IDS) {
    it(`plays only keys clear of the words, tile and controls on ${id}`, () => {
      const st = stageOf(id);
      const L = layRoll(st);
      expect(layRoll(st)).toEqual(L);
      expect(L.px).toBeGreaterThanOrEqual(L.F.x0);
      expect(L.px + L.pw).toBeLessThanOrEqual(L.F.x1);
      expect(L.topY).toBeLessThan(L.barY);
      expect(L.keyY + L.keyH).toBeLessThan(L.F.floor);
      // Every stop the stage has, with the tile and its words joined as the corner place joins them.
      const block = blocked({ ...st, geo: { ...st.geo, place: "corner" } }, 0).concat([st.geo.tile]);
      const played = Array.from(L.map).filter((k) => k >= 0);
      expect(played.length).toBeGreaterThan(COLS / 2);
      expect(new Set(played).size).toBe(played.length);
      for (const k of played) {
        const x = L.keys[k].x + L.keys[k].w / 2;
        expect(inside(x, L.keyY + 10, block) || inside(x, L.keyY + L.keyH - 10, block)).toBe(false);
      }
    });
  }

  it("keeps the box on the slip clear of the spool box and the working parts", () => {
    for (const id of ["ambient", "ambient-corner", "ambient-anchor"] as const) {
      const st = stageOf(id);
      const L = layRoll(st);
      expect(L.box).not.toBeNull();
      const b = L.box!;
      expect(b.x - b.w * 0.9).toBeGreaterThan(L.bx + L.bw);
      for (const r of blocked(rollStage(st), 0)) {
        const clear = b.x - b.w * 0.9 >= r[0] + r[2] || b.x + b.w <= r[0] || L.slipY <= r[1] || L.slipY - b.h >= r[1] + r[3];
        expect(clear).toBe(true);
      }
    }
  });

  it("frames the corner tile beside its words as the corner place", () => {
    const corner = layRoll(stageOf("ambient-corner"));
    const anchor = layRoll(stageOf("ambient-anchor"));
    expect(Math.abs(corner.px - anchor.px)).toBeLessThan(2);
    expect(Math.abs(corner.pw - anchor.pw)).toBeLessThan(2);
    expect(Array.from(corner.map)).toEqual(Array.from(anchor.map));
    expect(rollStage(stageOf("ambient")).geo.place).toBe("center");
  });
});
