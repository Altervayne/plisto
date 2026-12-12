// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { deckSpecs, pierSites, planDeck } from "./layout";
import { guards, meets } from "../shared/concrete";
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

function stageOf(id: LabLayoutId, hush: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], hush };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  return mockStage({ geo, size }, colours(isAmbientLayout(id), false));
}

const cases: [string, LabLayoutId, VisRect[]][] = [];
for (const id of LAB_LAYOUT_IDS) {
  cases.push([`${id}, long title`, id, longTitle(id)]);
  if (isAmbientLayout(id)) cases.push([`${id}, long title and lyric box`, id, [...longTitle(id), LYRICS]]);
}

// Whether the slab of a span, sampled along its length, passes over the rect (stage pixels).
function slabMeets(d: ReturnType<typeof deckSpecs>[number], cy: number, W: number, s0: number, q: VisRect): boolean {
  const ca = Math.cos(d.ang);
  const sa = Math.sin(d.ang);
  for (let s = s0; s <= s0 + d.span; s += 4) {
    const x = W / 2 + s * ca;
    const y = cy + s * sa;
    if (x > q[0] && x < q[0] + q[2] && y < q[1] + q[3] && y + d.th * 1.5 > q[1]) return true;
  }
  return false;
}

describe("planDeck", () => {
  for (const [name, id, hush] of cases) {
    describe(name, () => {
      const st = stageOf(id, hush);
      const G = guards(st);
      const floor = Math.min(st.h, G.floor);
      const len = st.w * 1.3;

      it("lays no deck span over the words or the lyric box", () => {
        for (const d of deckSpecs(floor)) {
          const { cy, cut } = planDeck(d, floor, st.w, len, G.text);
          cut.forEach((gone, i) => {
            if (gone) return;
            for (const q of G.text) expect(slabMeets(d, cy, st.w, -len / 2 + i * d.span, q)).toBe(false);
          });
        }
      });

      it("stands no pier in the words or the lyric box", () => {
        for (const d of deckSpecs(floor)) {
          const { cy } = planDeck(d, floor, st.w, len, G.text);
          const pw = d.th * 0.72;
          for (const p of pierSites(d, cy, st.w, len, G.text)) {
            for (const q of G.text) expect(meets([p.px - pw * 1.6, p.top, pw * 3.2, d.gy - p.top], q)).toBe(false);
          }
        }
      });

      if (!hush.includes(LYRICS)) {
        it("clears a title by height alone", () => {
          for (const d of deckSpecs(floor)) expect(planDeck(d, floor, st.w, len, G.text).cut.some(Boolean)).toBe(false);
        });
      }
    });
  }

  it("keeps a deck in its own range when the words leave it clear", () => {
    const st = stageOf("ambient", LAB_LAYOUTS.ambient.hush);
    const G = guards(st);
    const floor = Math.min(st.h, G.floor);
    for (const d of deckSpecs(floor)) {
      const { cy } = planDeck(d, floor, st.w, st.w * 1.3, G.text);
      expect(cy).toBeGreaterThanOrEqual(d.lo * floor);
      expect(cy).toBeLessThanOrEqual(d.hi * floor);
    }
  });

  it("leaves out only the spans a wall crosses", () => {
    const wall: VisRect = [500, 0, 100, 700];
    const [d] = deckSpecs(730);
    const { cut } = planDeck(d, 730, 1280, 1664, [wall]);
    expect(cut.some(Boolean)).toBe(true);
    expect(cut.every(Boolean)).toBe(false);
  });
});
