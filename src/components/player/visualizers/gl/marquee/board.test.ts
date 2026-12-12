// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { BOARD_ROWS, TITLE_CLEAR, layBoard } from "./board";
import { fitGeometry } from "../renderer";
import { grow, room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Board } from "./board";
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

// The veil's margin round a block of words.
const VEIL_GROW: [number, number] = [14, 9];
const LYRICS: VisRect = [340, 300, 600, 220];

// The words of each layout as a short, a long and a long two-line title would set them, kept on the stage.
const TITLES: Record<string, (id: LabLayoutId) => VisRect[]> = {
  default: (id) => LAB_LAYOUTS[id].hush,
  short: (id) => LAB_LAYOUTS[id].hush.map(([x, y, w, h]) => [x + w * 0.35, y, w * 0.3, h]),
  long: (id) => {
    const { width } = LAB_LAYOUTS[id];
    return LAB_LAYOUTS[id].hush.map(([x, y, w, h]) => {
      const x0 = Math.max(0, x - 140);
      return [x0, y, Math.min(width, x + w + 140) - x0, h];
    });
  },
  "two-line": (id) => {
    const { width } = LAB_LAYOUTS[id];
    return LAB_LAYOUTS[id].hush.map(([x, y, w, h]) => {
      const x0 = Math.max(0, x - 140);
      return [x0, y, Math.min(width, x + w + 140) - x0, h + 40];
    });
  },
};

function stageOf(id: LabLayoutId, hush: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], hush };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  return mockStage({ geo, size }, { light: false, ambient: isAmbientLayout(id), palette: new Float32Array(9), ground: [0.1, 0.1, 0.12] });
}

/** The lamps whose largest dot reaches into the rect. */
function under(B: Board, r: VisRect): number {
  const reach = B.p * 0.48;
  return B.lamps.filter((q) => q.x + reach > r[0] && q.x - reach < r[0] + r[2] && q.y + reach > r[1] && q.y - reach < r[1] + r[3]).length;
}

describe("Marquee board", () => {
  it("keeps every lamp off the grown words in every layout and title length, and off a lyric box", () => {
    for (const id of LAB_LAYOUT_IDS) {
      for (const [name, titleOf] of Object.entries(TITLES)) {
        for (const hush of [titleOf(id), [...titleOf(id), LYRICS]]) {
          const st = stageOf(id, hush);
          const B = layBoard(room(st));
          expect(B.lamps.length, `${id} ${name}`).toBeGreaterThan(0);
          for (const r of st.geo.hush) expect(under(B, grow(r, VEIL_GROW[0], VEIL_GROW[1])), `${id} ${name} ${r.join(",")}`).toBe(0);
        }
      }
    }
  });

  it("wraps a centered Player cover and ends the side runs above the title", () => {
    for (const titleOf of Object.values(TITLES)) {
      const st = stageOf("player", titleOf("player"));
      const B = layBoard(room(st));
      const [cx, cy, cw] = st.geo.cover;
      const top = Math.min(...st.geo.hush.map((r) => r[1]));
      const sides = B.lamps.filter((q) => q.y > cy && (q.x < cx || q.x > cx + cw));
      expect(sides.length).toBeGreaterThan(0);
      for (const q of sides) expect(q.y + B.p / 2).toBeLessThanOrEqual(top - TITLE_CLEAR + 1e-6);
      expect(B.lamps.some((q) => q.y < cy)).toBe(true);
    }
  });

  it("runs every lit place along the board across its full height", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const B = layBoard(room(stageOf(id, LAB_LAYOUTS[id].hush)));
      const rows = new Map<number, number>();
      for (const q of B.lamps) if (q.s >= 0) rows.set(q.s, (rows.get(q.s) ?? 0) + 1);
      for (const [s, n] of rows) {
        expect(s).toBeLessThan(B.total);
        expect(n).toBe(BOARD_ROWS);
      }
      // The two corner squares of the zipper are places without lamps.
      expect(B.total - rows.size).toBe(B.L.center && B.L.masked ? 2 * BOARD_ROWS : 0);
    }
  });
});
