// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { planWall } from "./panels";
import { guards, meets, rng } from "../shared/concrete";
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

const cases: [string, LabLayoutId, VisRect[]][] = [];
for (const id of LAB_LAYOUT_IDS) {
  cases.push([`${id}, its own words`, id, LAB_LAYOUTS[id].hush]);
  cases.push([`${id}, long title`, id, longTitle(id)]);
  if (isAmbientLayout(id)) cases.push([`${id}, lyric box`, id, [...longTitle(id), LYRICS]]);
}

describe("planWall", () => {
  for (const [name, id, hush] of cases) {
    describe(name, () => {
      const st = stageOf(id, hush);
      const G = guards(st);
      const plan = planWall(G, st.w, st.h, st.layout === "ambient", rng(13));
      const working = G.text.concat(G.ctrl, [G.art]);
      const above = plan.panels.filter((p) => p.q[1] < plan.floor);

      it("lays a wall with a fault in it", () => {
        expect(plan.panels.length).toBeGreaterThan(20);
        expect(plan.edges.length).toBeGreaterThan(0);
        expect(plan.panels.some((p) => p.terms.length > 0)).toBe(true);
      });

      it("pins every panel under the words, the controls or the cover, and never leaves one out", () => {
        for (const p of above) {
          if (!working.some((r) => meets(p.q, r))) continue;
          expect(p.pinned).toBe(true);
          expect(p.gone).toBe(false);
        }
      });

      it("sets every block of words on a plaque, and no plaque on another", () => {
        for (const t of G.text) expect(plan.plaques.some((q) => q[0] <= t[0] && q[1] <= t[1] && q[0] + q[2] >= t[0] + t[2] && q[1] + q[3] >= t[1] + t[3])).toBe(true);
        plan.plaques.forEach((a, i) => plan.plaques.slice(i + 1).forEach((b) => expect(meets(a, b)).toBe(false)));
      });

      it("never moves a pinned panel", () => {
        for (const p of plan.panels.filter((q) => q.pinned)) {
          expect(p.terms).toEqual([]);
          expect(p.drop).toBe(false);
        }
      });

      it("stops a fault at a course rather than push it into a pinned panel", () => {
        for (const p of plan.panels) {
          if (p.pinned) continue;
          const line = plan.panels.filter((q) => q.row === p.row);
          for (const [, side] of p.terms) {
            // Everything the fault pushes lies on the far side of every pinned panel in the course.
            for (const q of line.filter((o) => o.pinned)) {
              if (side < 0) expect(p.q[0] + p.q[2]).toBeLessThanOrEqual(q.q[0]);
              else expect(p.q[0]).toBeGreaterThanOrEqual(q.q[0] + q.q[2]);
            }
          }
        }
      });
    });
  }
});
