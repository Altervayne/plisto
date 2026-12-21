// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { bucketAt, discAt, findPose, latheStops } from "./pose";
import { fitGeometry } from "../renderer";
import { analogFrame, blocked, inside } from "../shared/analog";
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

describe("findPose", () => {
  it("keeps the stylus on the stage and off the working parts on every lab layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const F = analogFrame(st);
      const P = findPose(st, F);
      expect(P.px, id).toBeGreaterThan(F.x0);
      expect(P.px, id).toBeLessThan(F.x1);
      expect(P.py, id).toBeGreaterThan(0);
      expect(P.py, id).toBeLessThan(F.floor);
      expect(inside(P.px, P.py, latheStops(st)), id).toBe(false);
    }
  });

  it("joins a small centered tile to the words beside it as one stop", () => {
    const st = stageOf("ambient-corner");
    const t = st.geo.tile;
    const words = st.geo.hush.find((r) => r[0] > t[0] + t[2]);
    expect(words).toBeDefined();
    if (!words) return;
    // Midway between the tile and its words, where the padded stops alone leave a free notch.
    const gapX = (t[0] + t[2] + words[0]) / 2;
    const gapY = t[1] + t[3] / 2;
    expect(inside(gapX, gapY, blocked(st, 8))).toBe(false);
    expect(inside(gapX, gapY, latheStops(st))).toBe(true);
  });
});

describe("discAt", () => {
  it("brings the disc centre nearer the stylus as the cut walks in", () => {
    const st = stageOf("ambient");
    const F = analogFrame(st);
    const P = findPose(st, F);
    const a = discAt(F, P, 0, 0);
    const b = discAt(F, P, 1, 0);
    expect(a.rc).toBeCloseTo(a.R, 6);
    expect(b.rc).toBeCloseTo(a.R * 0.38, 6);
    expect(Math.hypot(b.cx - P.px, b.cy - P.py)).toBeCloseTo(b.rc, 6);
  });

  it("walks the cut across every bucket from the rim to the inner radius", () => {
    const R = 1000;
    expect(bucketAt(R, R, 900)).toBe(0);
    expect(bucketAt(R, R * 0.38, 900)).toBe(899);
    expect(bucketAt(R, R * 0.69, 900)).toBe(450);
    expect(bucketAt(R, R + 5, 900)).toBe(0);
  });
});
