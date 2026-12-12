// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { DEPTH, layPlaza } from "./plaza";
import { fitGeometry } from "../renderer";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LYRICS: VisRect = [340, 300, 600, 220];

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
  return mockStage({ geo, size }, { light: false, ambient: isAmbientLayout(id), palette: new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]), ground: [0.1, 0.1, 0.12] });
}

// A cover whose brightness runs across it, so the blocks stand at every rest height.
const ramp = (n: number) => {
  const px = new Uint8ClampedArray(n * n * 4);
  for (let k = 0; k < n * n; k++) px.fill(Math.round((255 * (k % n)) / Math.max(1, n - 1)), k * 4, k * 4 + 4);
  return px;
};

function lcg(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const overlaps = (x0: number, y0: number, x1: number, y1: number, r: VisRect) => x1 > r[0] && x0 < r[0] + r[2] && y1 > r[1] && y0 < r[1] + r[3];

const cases: [string, LabLayoutId, VisRect[]][] = [];
for (const id of LAB_LAYOUT_IDS) {
  cases.push([`${id}, its own words`, id, LAB_LAYOUTS[id].hush]);
  cases.push([`${id}, long title`, id, longTitle(id)]);
  if (isAmbientLayout(id)) cases.push([`${id}, lyric box`, id, [...longTitle(id), LYRICS]]);
}

describe("layPlaza", () => {
  for (const [name, id, hush] of cases) {
    describe(name, () => {
      const st = stageOf(id, hush);
      const L = room(st);
      const P = layPlaza(st, L, ramp, lcg(7));
      const r = P.a * 0.9;

      // The lab's ambient-corner frames on the small corner tile, which the ambient stage never does: its corner
      // place frames on the anchor. The slab there is only checked for islands and clearance.
      const real = id !== "ambient-corner";

      it("builds a slab of blocks with cubes waiting over it", () => {
        if (!real) return;
        expect(P.cells.length).toBeGreaterThan(60);
        expect(P.open.some((o) => o.length > 0)).toBe(true);
      });

      it("keeps one connected piece, with no island", () => {
        const spots = new Set([...P.cells, ...P.hidden].map((c) => c.i + "," + c.j));
        const [first] = spots;
        const seen = new Set([first]);
        const todo = [first];
        while (todo.length) {
          const [i, j] = (todo.pop() as string).split(",").map(Number);
          for (const n of [`${i + 1},${j}`, `${i - 1},${j}`, `${i},${j + 1}`, `${i},${j - 1}`]) {
            if (spots.has(n) && !seen.has(n)) {
              seen.add(n);
              todo.push(n);
            }
          }
        }
        expect(seen.size).toBe(spots.size);
      });

      it("stands every block at rest clear of the words and the corner tile", () => {
        const keepOff = L.center ? L.hush : [...L.hush, L.tile];
        for (const c of P.cells) {
          const top = c.sy - c.rest * P.a - r / 2;
          const bottom = c.sy + r / 2 + DEPTH * P.a;
          for (const q of keepOff) expect(overlaps(c.sx - r, top, c.sx + r, bottom, q), `${c.i},${c.j}`).toBe(false);
        }
      });

      it("leaves only the rim of a centered cover tile over built blocks", () => {
        if (!L.center) return;
        const t = L.tile;
        for (const c of P.cells) {
          const inside = c.sx > t[0] + P.a && c.sx < t[0] + t[2] - P.a && c.sy > t[1] && c.sy < t[1] + t[3] - P.a * 0.5;
          expect(inside, `${c.i},${c.j}`).toBe(false);
        }
      });

      it("waits cubes only over kept blocks", () => {
        const kept = new Set(P.cells);
        for (const o of P.open) for (const c of o) expect(kept.has(c)).toBe(true);
      });
    });
  }
});
