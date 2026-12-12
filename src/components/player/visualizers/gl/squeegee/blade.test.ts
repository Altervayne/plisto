// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { PULL_AREA, createBlade } from "./blade";
import { keep } from "../shared/paint";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Scratch } from "../shared/paint";

// A 2D context that counts the rects it is asked to fill and draws nothing.
function countingScratch(): { scratch: Scratch; fills: () => number } {
  let fills = 0;
  const make = (w: number, h: number) => {
    const ctx: Record<string | symbol, unknown> = {
      fillRect: () => {
        fills++;
      },
    };
    const proxy = new Proxy(ctx, {
      get: (t, p) => (p in t ? t[p] : () => {}),
      set: () => true,
    });
    return { width: w, height: h, getContext: () => proxy } as unknown as OffscreenCanvas;
  };
  return { scratch: make, fills: () => fills };
}

function stageOf(id: LabLayoutId, light = false) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  const palette = new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]);
  return mockStage({ geo, size }, { light, ambient: isAmbientLayout(id), palette, ground: [0.1, 0.1, 0.12] });
}

describe("the Squeegee blade", () => {
  it("never lets a beat pull cover more than its share of the stage", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const { scratch } = countingScratch();
      const B = createBlade(scratch);
      const st = stageOf(id);
      B.restart(st, { trackSeq: 0, still: false }, keep(st), 0);
      for (let i = 0; i < 400; i++) {
        const p = B.start((i % 11) / 10, 0.5, (i % 7) / 7, "beat");
        B.pulls.pop();
        expect((Math.abs(p.end - p.from) * p.len) / (st.w * st.h)).toBeLessThanOrEqual(PULL_AREA + 1e-9);
      }
    }
  });

  it("lifts a beat pull off the canvas within 0.3 s", () => {
    const { scratch } = countingScratch();
    const B = createBlade(scratch);
    const st = stageOf("ambient");
    B.restart(st, { trackSeq: 0, still: false }, keep(st), 0);
    for (let i = 0; i < 10; i++) {
      B.start((i % 5) / 4, 0.7, 0.5, "beat");
      let frames = 0;
      while (B.pulls.length) {
        B.drag(1 / 60);
        frames++;
      }
      expect(frames).toBeLessThanOrEqual(18);
    }
  });

  it("lays a pull's paint by its length and travel, never by the time it takes", () => {
    for (const dt of [1 / 240, 1 / 60, 1 / 20]) {
      const { scratch, fills } = countingScratch();
      const B = createBlade(scratch);
      const st = stageOf("player");
      B.restart(st, { trackSeq: 3, still: false }, keep(st), 0);
      const before = fills();
      const p = B.start(0.8, 1, 0.3, "beat");
      let frames = 0;
      while (B.pulls.length) {
        B.drag(dt);
        frames++;
      }
      // Each step of the blade lays at most one rect per strip, plus the bead and the ridge; a frame cuts one step short.
      const strips = Math.max(2, Math.round(p.len / 1.7));
      const steps = Math.ceil(Math.abs(p.end - p.from) / 3) + frames;
      expect(fills() - before).toBeLessThanOrEqual(strips * (steps + 2));
      expect(fills() - before).toBeGreaterThan(strips * 2);
    }
  });

  it("repeats a picture for the same track and starts another for the next", () => {
    const run = (trackSeq: number) => {
      const { scratch } = countingScratch();
      const B = createBlade(scratch);
      const st = stageOf("player-corner");
      B.restart(st, { trackSeq, still: false }, keep(st), 0);
      return Array.from({ length: 12 }, () => {
        const p = B.start(0.5, 0.5, 0.5, "beat");
        return [p.from, p.end, p.len, p.A, p.B];
      });
    };
    expect(run(2)).toEqual(run(2));
    expect(run(3)).not.toEqual(run(2));
  });
});
