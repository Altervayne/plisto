// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { FIGURES, fitFigure } from "./fit";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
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

// A long two-line title beside the cover, and a lyric box across the middle of the stage.
const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];
const LYRICS: VisRect[] = [[650, 239, 440, 171], [240, 300, 800, 120]];

const cases: [string, ReturnType<typeof roomOf>][] = [
  ...LAB_LAYOUT_IDS.map((id): [string, ReturnType<typeof roomOf>] => [id, roomOf(id)]),
  ["ambient-side long title", roomOf("ambient-side", LONG_TITLE)],
  ["ambient-side lyrics", roomOf("ambient-side", LYRICS)],
  ["ambient lyrics", roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, [240, 300, 800, 120]])],
];

describe("fitFigure", () => {
  it("keeps the figure inside the room and off every hard rect it is not framing", () => {
    for (const [name, L] of cases) {
      const p = fitFigure(L);
      const B = L.b;
      expect(p.ax, name).toBeGreaterThanOrEqual(0);
      expect(p.cx - p.ax, name).toBeGreaterThanOrEqual(B.x0 - 1);
      expect(p.cx + p.ax, name).toBeLessThanOrEqual(B.x1 + 1);
      expect(p.cy - p.ay, name).toBeGreaterThanOrEqual(B.y0 - 1);
      expect(p.cy + p.ay, name).toBeLessThanOrEqual(B.y1 + 1);
      const framed = L.hard.some((r) => p.cx > r[0] && p.cx < r[0] + r[2] && p.cy > r[1] && p.cy < r[1] + r[3]);
      if (framed) continue;
      for (const r of L.hard) {
        const apart = p.cx + p.ax < r[0] || p.cx - p.ax > r[0] + r[2] || p.cy + p.ay < r[1] || p.cy - p.ay > r[1] + r[3];
        expect(apart, `${name} against ${r.join(",")}`).toBe(true);
      }
    }
  });

  it("frames a lyric box that sits over the middle, centred on the box", () => {
    const L = roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, [240, 300, 800, 120]]);
    const box = L.hard.find((r) => L.cover.cx > r[0] && L.cover.cx < r[0] + r[2] && L.cover.cy > r[1] && L.cover.cy < r[1] + r[3]);
    expect(box).toBeDefined();
    const p = fitFigure(L);
    expect(p.cx).toBeCloseTo(box![0] + box![2] / 2);
    expect(p.cy).toBeCloseTo(box![1] + box![3] / 2);
  });

  it("weights each figure so the densest is 1 and a simpler one is heavier", () => {
    const p = fitFigure(roomOf("player"));
    expect(p.heft).toHaveLength(FIGURES.length);
    expect(p.heft[FIGURES.length - 1]).toBeCloseTo(1);
    for (const h of p.heft) expect(h).toBeGreaterThanOrEqual(1 - 1e-9);
  });
});
