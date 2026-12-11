// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { MAX_LIFT, layoutEstate, roofRect } from "./layout";
import { meets } from "../shared/concrete";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LYRICS: VisRect = [340, 300, 600, 220];

const colours = (ambient: boolean, light: boolean): Pick<Frame, "light" | "ambient" | "palette" | "ground"> => ({
  light,
  ambient,
  palette: new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]),
  ground: [0.1, 0.1, 0.12],
});

// A long two-line title: every block of words widened and grown a line taller, kept on the stage.
function longTitle(id: LabLayoutId): VisRect[] {
  const { width } = LAB_LAYOUTS[id];
  return LAB_LAYOUTS[id].hush.map(([x, y, w, h]) => {
    const x0 = Math.max(0, x - 140);
    return [x0, y, Math.min(width, x + w + 140) - x0, h + 40];
  });
}

function stageOf(id: LabLayoutId, hush: VisRect[], light = false) {
  const layout = { ...LAB_LAYOUTS[id], hush };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  return mockStage({ geo, size }, colours(isAmbientLayout(id), light));
}

const cases: [string, LabLayoutId, VisRect[]][] = [];
for (const id of LAB_LAYOUT_IDS) {
  cases.push([`${id}, long title`, id, longTitle(id)]);
  if (isAmbientLayout(id)) cases.push([`${id}, lyric box`, id, [...longTitle(id), LYRICS]]);
}

describe("layoutEstate", () => {
  for (const [name, id, hush] of cases) {
    describe(name, () => {
      const st = stageOf(id, hush);
      const E = layoutEstate(st);
      const words = st.geo.hush;
      const controls = st.geo.controls.map((c) => c.rect);
      const tile = st.geo.tile;

      it("lays an estate", () => {
        expect(E.blocks.length).toBeGreaterThan(10);
      });

      it("keeps every roof at full height off the words, the controls and the tile", () => {
        for (const b of E.blocks) {
          const roof = roofRect(b.fp, E.cam, E.pd, b.top * MAX_LIFT);
          for (const r of [...words, ...controls, tile]) expect(meets(roof, r)).toBe(false);
        }
      });

      it("stands no block on the words, the controls or the tile", () => {
        for (const b of E.blocks) for (const r of [...words, ...controls, tile]) expect(meets(b.fp, r)).toBe(false);
      });
    });
  }

  it("lays the same estate in both themes", () => {
    const dark = layoutEstate(stageOf("ambient", LAB_LAYOUTS.ambient.hush));
    const light = layoutEstate(stageOf("ambient", LAB_LAYOUTS.ambient.hush, true));
    expect(light.blocks.map((b) => b.fp)).toEqual(dark.blocks.map((b) => b.fp));
  });
});
