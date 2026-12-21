// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { TUBE_W, hzLabel, layNixie } from "./layout";
import { fitGeometry } from "../renderer";
import { analogFrame } from "../shared/analog";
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

// A tube's glass and its window, against a rect.
const meets = (x: number, top: number, bot: number, r: VisRect) =>
  x - 6 < r[0] + r[2] && x + TUBE_W + 6 > r[0] && top - 6 < r[1] + r[3] && bot + 6 > r[1];

describe("hzLabel", () => {
  it("prints 32 Hz to 16 kHz on a log scale", () => {
    expect(hzLabel(0)).toBe("32");
    expect(hzLabel(1)).toBe("16k");
    expect(hzLabel(0.5)).toBe("720");
  });
});

describe("layNixie", () => {
  it("keeps every tube inside the stage and off the words, the modules and a centered Player cover", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const F = analogFrame(st);
      const L = layNixie(st);
      expect(L.tubes.length, id).toBeGreaterThan(0);
      const keep = quietRects(st.geo).concat(L.mods.map((m) => m.box));
      if (st.layout === "player" && st.geo.place !== "corner") keep.push(st.geo.cover);
      for (const t of L.tubes) {
        expect(t.x, id).toBeGreaterThanOrEqual(F.x0);
        expect(t.x + TUBE_W, id).toBeLessThanOrEqual(F.x1);
        expect(t.bot, id).toBeLessThan(F.floor);
        for (const r of keep) expect(meets(t.x, t.top, t.bot, r), `${id} tube ${t.i}`).toBe(false);
      }
    }
  });

  it("starts the tubes under a corner tile below the tile and its words", () => {
    for (const id of ["ambient-corner", "ambient-anchor"] as const) {
      const st = stageOf(id);
      const t = st.geo.tile;
      const under = layNixie(st).tubes.filter((tb) => tb.x < t[0] + t[2] && tb.x + TUBE_W > t[0]);
      expect(under.length, id).toBeGreaterThan(0);
      for (const tb of under) expect(tb.top, id).toBeGreaterThan(t[1] + t[3]);
    }
  });

  it("places a digit module on every lab layout, inside the stage", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const F = analogFrame(st);
      const L = layNixie(st);
      expect(L.mods.length, id).toBeGreaterThan(0);
      for (const m of L.mods) {
        expect(m.x0, id).toBeGreaterThanOrEqual(F.x0);
        expect(m.x0 + m.tot, id).toBeLessThanOrEqual(F.x1);
        expect(m.y0, id).toBeGreaterThan(0);
      }
    }
  });
});
