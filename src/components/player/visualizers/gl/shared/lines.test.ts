// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { band, fitBox, fitCircle, inks, levelLight, lineKey, ramp, room } from "./lines";
import { mockStage } from "./mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { MockRgb } from "./mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

const colours: Pick<Frame, "light" | "ambient" | "palette" | "ground"> = {
  light: false,
  ambient: false,
  palette: new Float32Array([0.9, 0.5, 0.35, 0.23, 0.58, 0.68, 0.05, 0.05, 0.1]),
  ground: [0.05, 0.05, 0.06],
};

function stageOf(id: LabLayoutId, light = false, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo = blank();
  fitGeometry(geo, layout, size.h, 1);
  return mockStage({ geo, size }, { ...colours, light, ambient: isAmbientLayout(id) });
}

const meets = (a: VisRect, b: VisRect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

describe("room", () => {
  it("fills the hero column above the seek bar in the Player and the stage above it in ambient", () => {
    expect(room(stageOf("player")).b).toEqual({ x0: 160, x1: 840, y0: 0, y1: 586 });
    expect(room(stageOf("ambient-side")).b).toEqual({ x0: 0, x1: 1280, y0: 0, y1: 643 });
    expect(room(stageOf("player")).masked).toBe(true);
    expect(room(stageOf("ambient")).masked).toBe(false);
  });

  it("steers round the words beside a cover, passes behind the words tucked under it, and keeps off the corner tile", () => {
    const player = room(stageOf("player", false, [[350, 450, 300, 28], [300, 484, 400, 20]]));
    expect(player.center).toBe(true);
    expect(player.hush).toHaveLength(2);
    expect(player.hard).toEqual([[300, 484, 400, 20]]);
    expect(room(stageOf("ambient-side")).hard).toEqual([[650, 239, 440, 171]]);
    const corner = room(stageOf("player-corner"));
    expect(corner.center).toBe(false);
    expect(corner.hard).toContainEqual([184, 48, 96, 96]);
  });
});

describe("fitBox and fitCircle", () => {
  it("stay in the room and off the hard rects in every lab layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const L = room(stageOf(id));
      const { cx, cy } = L.cover;
      const box = fitBox(L, cx, cy);
      const r: VisRect = [cx - box.ax, cy - box.ay, box.ax * 2, box.ay * 2];
      if (box.s > 0) {
        expect(r[0]).toBeGreaterThanOrEqual(L.b.x0);
        expect(r[0] + r[2]).toBeLessThanOrEqual(L.b.x1);
        for (const q of L.hard) expect(meets(r, q)).toBe(false);
      }
      const c = fitCircle(L, cx, cy);
      expect(c.R).toBeGreaterThan(0);
      for (const q of L.hard) {
        const d = Math.hypot(Math.max(q[0] - c.x, 0, c.x - q[0] - q[2]), Math.max(q[1] - c.y, 0, c.y - q[1] - q[3]));
        expect(d).toBeGreaterThanOrEqual(c.R);
      }
    }
  });
});

describe("inks", () => {
  const lum = (c: MockRgb) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  const palette: MockRgb[] = [[230, 128, 90], [59, 149, 173], [12, 12, 26]];

  it("lifts a dark colour to glow on the dark ground and deepens a bright one to print on the light one", () => {
    const dark = inks(palette, false);
    const light = inks(palette, true);
    for (const c of dark) expect(lum(c)).toBeGreaterThan(100);
    for (const c of light) expect(lum(c)).toBeLessThanOrEqual(106);
    for (const c of [...dark, ...light]) for (const v of c) expect(v >= 0 && v <= 255).toBe(true);
  });

  it("ramps from the first ink through the second to the third", () => {
    const cols: MockRgb[] = [[0, 0, 0], [100, 100, 100], [200, 200, 200]];
    expect(ramp(cols, 0)).toEqual([0, 0, 0]);
    expect(ramp(cols, 0.5)).toEqual([100, 100, 100]);
    expect(ramp(cols, 2)).toEqual([200, 200, 200]);
  });
});

describe("band and levelLight", () => {
  it("reads a band between two indices and clamps past the ends", () => {
    const b = [0, 1, 0.5];
    expect(band(b, 0.5)).toBe(0.5);
    expect(band(b, -3)).toBe(0);
    expect(band(b, 9)).toBe(0.5);
  });

  it("runs from its floor at silence to 1 at full level", () => {
    expect(levelLight(0)).toBe(0.55);
    expect(levelLight(1)).toBe(1);
    expect(levelLight(0, 0.4)).toBe(0.4);
  });
});

describe("lineKey", () => {
  it("changes with the theme and the words, never with the cover colours", () => {
    const a = stageOf("ambient-side");
    expect(lineKey(stageOf("ambient-side", true))).not.toBe(lineKey(a));
    expect(lineKey(stageOf("ambient-side", false, [[650, 200, 440, 250]]))).not.toBe(lineKey(a));
    expect(lineKey({ ...a, palette: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] })).toBe(lineKey(a));
  });
});
