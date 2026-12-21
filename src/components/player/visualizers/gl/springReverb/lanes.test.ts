// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { clearBands, laySpring } from "./lanes";
import { fitGeometry } from "../renderer";
import { mockStage } from "../shared/mockStage";
import { quietRects } from "../shared/rings";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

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

const overlaps = (a: VisRect, b: VisRect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

describe("clearBands", () => {
  it("finds the bands above and below a rect the line crosses", () => {
    const bands = clearBands(0, 100, 0, 50, [[10, 40, 20, 20]], 0);
    expect(bands[0][0]).toBe(0);
    expect(bands[0][1]).toBeLessThanOrEqual(42);
    expect(bands[1][0]).toBeGreaterThanOrEqual(60);
  });

  it("ignores a rect the line passes beside", () => {
    expect(clearBands(0, 100, 0, 50, [[60, 40, 20, 20]], 0)).toEqual([[0, 100]]);
  });
});

describe("laySpring", () => {
  for (const id of LAB_LAYOUT_IDS) {
    it(`lays the same tank twice, its springs inside the pan and off the cover and the words, on ${id}`, () => {
      const st = stageOf(id);
      const L = laySpring(st);
      expect(laySpring(st)).toEqual(L);
      expect(L.lanes.length).toBeGreaterThan(0);
      expect(L.lanes.length).toBeLessThanOrEqual(4);
      const [px, py, pw, ph] = L.pan;
      const keep = st.geo.place === "corner" ? quietRects(st.geo) : [st.geo.cover, ...quietRects(st.geo)];
      for (const ln of L.lanes) {
        const tube: VisRect = L.up
          ? [ln.y - ln.D / 2, L.a0, ln.D, L.len]
          : [L.a0, ln.y - ln.D / 2, L.len, ln.D];
        expect(tube[0]).toBeGreaterThanOrEqual(px);
        expect(tube[1]).toBeGreaterThanOrEqual(py);
        expect(tube[0] + tube[2]).toBeLessThanOrEqual(px + pw);
        expect(tube[1] + tube[3]).toBeLessThanOrEqual(py + ph);
        for (const r of keep) expect(overlaps(tube, r)).toBe(false);
      }
      if (L.label) {
        for (const r of keep) expect(overlaps(L.label, r)).toBe(false);
        expect(L.label[0]).toBeGreaterThanOrEqual(px + 16);
        expect(L.label[1]).toBeGreaterThanOrEqual(py + 16);
        expect(L.label[0] + L.label[2]).toBeLessThanOrEqual(px + pw - 16);
        expect(L.label[1] + L.label[3]).toBeLessThanOrEqual(py + ph - 16);
      }
    });
  }

  it("stands the tank on end in the centered Player", () => {
    expect(laySpring(stageOf("player")).up).toBe(true);
  });
});
