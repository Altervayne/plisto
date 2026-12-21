// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { SWEEP, layVu, scalePos } from "./geometry";
import { fitGeometry } from "../renderer";
import { analogFrame, blocked } from "../shared/analog";
import { mockStage } from "../shared/mockStage";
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

const meets = (a: VisRect, b: VisRect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

describe("scalePos", () => {
  it("runs 0 at -20 dB to 1 at +3 dB, spreading toward the top", () => {
    expect(scalePos(-20)).toBeCloseTo(0, 6);
    expect(scalePos(3)).toBeCloseTo(1, 6);
    expect(scalePos(3) - scalePos(2)).toBeGreaterThan(scalePos(-9) - scalePos(-10));
  });
});

describe("layVu", () => {
  it("keeps the pivot under the seek bar and the sweep within a quarter turn on every lab layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const g = layVu(st);
      const F = analogFrame(st);
      expect(g.py).toBeGreaterThanOrEqual(F.floor + 24 - 1e-6);
      expect(g.sw).toBeGreaterThan(0);
      expect(g.sw).toBeLessThanOrEqual(SWEEP);
    }
  });

  it("keeps the end figures inside the column on a narrow stage", () => {
    const st = stageOf("player");
    const g = layVu(st);
    const F = analogFrame(st);
    const reach = Math.sin(g.sw) * (g.scaleR + 30);
    expect(g.px - reach).toBeGreaterThanOrEqual(F.x0 + 46 - 1e-6);
    expect(g.px + reach).toBeLessThanOrEqual(F.x1 - 46 + 1e-6);
  });

  it("finds a badge off the working parts in the Player and in ambient", () => {
    for (const id of ["player", "ambient"] as LabLayoutId[]) {
      const st = stageOf(id);
      const { plate } = layVu(st);
      expect(plate).not.toBeNull();
      if (!plate) continue;
      const [x, y, s] = plate;
      for (const q of blocked(st, 0)) expect(meets([x, y, s, s], q)).toBe(false);
    }
  });
});
