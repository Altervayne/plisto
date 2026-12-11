// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { mockStage } from "./mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

const colours: Pick<Frame, "light" | "ambient" | "palette" | "ground"> = {
  light: false,
  ambient: false,
  palette: new Float32Array([1, 0, 0, 0, 0.5, 1, 0.2, 0.4, 0.6]),
  ground: [0.1, 0.2, 0.3],
};

// The lab layout through the renderer's fit, as a kit holds it at a pixel ratio.
function kitOf(id: LabLayoutId, dpr = 1) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width * dpr, h: layout.height * dpr, dpr };
  const geo = blank();
  fitGeometry(geo, layout, size.h, dpr);
  return { layout, kit: { geo, size } };
}

describe("mockStage", () => {
  it("returns every lab layout's own CSS rects at any pixel ratio", () => {
    for (const dpr of [1, 1.5, 2]) {
      for (const id of LAB_LAYOUT_IDS) {
        const { layout, kit } = kitOf(id, dpr);
        const s = mockStage(kit, { ...colours, ambient: isAmbientLayout(id) });
        expect(s.w).toBe(layout.width);
        expect(s.h).toBe(layout.height);
        expect(s.dpr).toBe(dpr);
        expect(s.layout).toBe(isAmbientLayout(id) ? "ambient" : "player");
        expect(s.geo.cover).toEqual(layout.cover);
        expect(s.geo.radius).toBe(layout.radius);
        expect(s.geo.tileRadius).toBe(layout.radius);
        expect(s.geo.place).toBe(layout.place);
        expect(s.geo.tile).toEqual(layout.tile ?? layout.cover);
        expect(s.geo.hush).toEqual(layout.hush);
        expect(s.geo.floor).toBe(layout.floor);
        expect(s.geo.mask).toEqual(layout.mask);
        expect(s.geo.controls).toEqual(layout.controls.map((c) => ({ role: c.role, rect: c.rect })));
      }
    }
  });

  it("bounds the text blocks with the text rect", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const { layout, kit } = kitOf(id);
      const [x, y, w, h] = mockStage(kit, colours).geo.text;
      for (const r of layout.hush) {
        expect(r[0]).toBeGreaterThanOrEqual(x);
        expect(r[1]).toBeGreaterThanOrEqual(y);
        expect(r[0] + r[2]).toBeLessThanOrEqual(x + w + 1e-9);
        expect(r[1] + r[3]).toBeLessThanOrEqual(y + h + 1e-9);
      }
    }
    expect(mockStage(kitOf("player").kit, colours).geo.text).toEqual([300, 450, 400, 54]);
  });

  it("puts an empty text rect on the cover's centre when there are no words", () => {
    const { kit } = kitOf("ambient");
    kit.geo.hush = [];
    expect(mockStage(kit, colours).geo.text).toEqual([640, 350, 0, 0]);
  });

  it("avoids the Player's stage beside the hero column, and nothing in ambient", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const avoid = mockStage(kitOf(id).kit, colours).geo.avoid;
      if (isAmbientLayout(id)) expect(avoid).toEqual([]);
      // Hero [160, 40, 680, 480] on a 1000 x 680 stage.
      else expect(avoid).toEqual([[0, 0, 160, 680], [840, 0, 160, 680]]);
    }
  });

  it("keeps a faded control group", () => {
    const { layout, kit } = kitOf("ambient-side");
    kit.geo.controls = kit.geo.controls.map((c) => ({ ...c, shown: false }));
    expect(mockStage(kit, colours).geo.controls.map((c) => c.rect)).toEqual(layout.controls.map((c) => c.rect));
  });

  it("gives the theme as 0 or 1 and the colours in 0..255", () => {
    const { kit } = kitOf("player");
    const dark = mockStage(kit, colours);
    expect(dark.light).toBe(0);
    expect(mockStage(kit, { ...colours, light: true }).light).toBe(1);
    expect(dark.palette.map((c) => c.map((v) => Math.round(v)))).toEqual([[255, 0, 0], [0, 128, 255], [51, 102, 153]]);
    expect(dark.ground.map((v) => Math.round(v))).toEqual([26, 51, 77]);
  });
});
