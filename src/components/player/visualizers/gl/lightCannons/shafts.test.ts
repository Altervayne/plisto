// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { ROOF_TOP, beamEnd, beamW, beamX, keepOut, layoutShafts, slabOf } from "./shafts";
import { guards, rng } from "../shared/concrete";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LYRICS: VisRect = [340, 300, 600, 220];

const colours = (ambient: boolean): Pick<Frame, "light" | "ambient" | "palette" | "ground"> => ({
  light: false,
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

function stageOf(id: LabLayoutId, hush: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], hush };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  return mockStage({ geo, size }, colours(isAmbientLayout(id)));
}

describe("beamEnd", () => {
  const s = { x: 100, foot: 140, wt: 10, wb: 16, lean: 0.5, band: 0, nb: 4, col: [255, 255, 255], v: 0, end: 0 };

  it("runs to the floor when nothing is in the way", () => {
    expect(beamEnd(s, 100, 500, [[600, 200, 100, 100]])).toBe(500);
  });

  it("stops at the first rect it meets", () => {
    const end = beamEnd(s, 100, 500, [[100, 300, 400, 80]]);
    expect(end).toBeGreaterThanOrEqual(240);
    expect(end).toBeLessThanOrEqual(300);
  });

  it("is not stopped by a rect above the roof's underside", () => {
    expect(beamEnd(s, 100, 500, [[0, 0, 800, 90]])).toBe(500);
  });
});

describe("layoutShafts", () => {
  const cases = LAB_LAYOUT_IDS.flatMap((id) => [
    [id, "its own words", LAB_LAYOUTS[id].hush] as const,
    [id, "a long title", longTitle(id)] as const,
    [id, "a lyric box", LAB_LAYOUTS[id].hush.concat([LYRICS])] as const,
  ]);

  it.each(cases)("%s with %s: no beam crosses the words, the cover, the controls or the queue", (id, _name, hush) => {
    const st = stageOf(id, hush);
    const G = guards(st);
    const slab = slabOf(G, st.h);
    const yS = ROOF_TOP + slab;
    const floor = Math.min(st.h, G.floor) - 10;
    const shafts = layoutShafts(G, st.w, slab, floor, st.layout === "ambient", st.palette, rng(31));
    const keep = keepOut(G);
    if (hush === LAB_LAYOUTS[id].hush) expect(shafts.length).toBeGreaterThanOrEqual(2);
    for (const s of shafts) {
      for (let y = yS; y < s.end; y += 2) {
        const x0 = beamX(s, yS, y) - beamW(s, yS, y);
        const x1 = beamX(s, yS, y) + beamW(s, yS, y);
        for (const r of keep) {
          const inside = y >= r[1] && y <= r[1] + r[3] && x1 > r[0] && x0 < r[0] + r[2];
          expect(inside).toBe(false);
        }
      }
    }
  });
});
