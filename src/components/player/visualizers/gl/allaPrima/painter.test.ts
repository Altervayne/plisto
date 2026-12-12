// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createPainter, WET_MAX } from "./painter";
import { gap, keep } from "../shared/paint";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Scratch } from "../shared/paint";

// A 2D context that records the strokes it is asked for and draws nothing; the cover reads as mid grey.
function stubScratch(): { scratch: Scratch; strokes: () => number } {
  let strokes = 0;
  const make = (w: number, h: number) => {
    const ctx: Record<string | symbol, unknown> = {
      stroke: () => {
        strokes++;
      },
      getImageData: (_x: number, _y: number, iw: number, ih: number) => ({ data: new Uint8ClampedArray(iw * ih * 4).fill(128) }),
      createImageData: (iw: number, ih: number) => ({ data: new Uint8ClampedArray(iw * ih * 4) }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    };
    const proxy = new Proxy(ctx, {
      get: (t, p) => (p in t ? t[p] : () => {}),
      set: () => true,
    });
    return { width: w, height: h, getContext: () => proxy } as unknown as OffscreenCanvas;
  };
  return { scratch: make, strokes: () => strokes };
}

function stageOf(id: LabLayoutId, light = false) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  const palette = new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]);
  return mockStage({ geo, size }, { light, ambient: isAmbientLayout(id), palette, ground: [0.1, 0.1, 0.12] });
}

const cover = {} as ImageBitmap;

describe("the Alla Prima painter", () => {
  it("starts every layout from an underpainting with no wet paint", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const { scratch, strokes } = stubScratch();
      const P = createPainter(scratch);
      const st = stageOf(id);
      P.restart(st, { cover, trackSeq: 0 }, keep(st));
      expect(P.laid).toBeGreaterThan(P.base * 0.5);
      expect(strokes()).toBeGreaterThan(P.laid * 4);
      expect(P.wet).toEqual([]);
    }
  });

  it("keeps the wet list bounded over a long song", () => {
    const { scratch } = stubScratch();
    const P = createPainter(scratch);
    const st = stageOf("ambient");
    const rects = keep(st);
    P.restart(st, { cover, trackSeq: 0 }, rects);
    for (let i = 0; i < 2000; i++) {
      P.mark(rects, i % 3 ? null : [st.w / 2, st.h / 3, 52], 0.5, i % 4 === 0 ? 1 : 0);
      expect(P.wet.length).toBeLessThanOrEqual(WET_MAX);
    }
    expect(P.wet).toHaveLength(WET_MAX);
  });

  it("repeats a picture for the same track and starts another for the next", () => {
    const run = (trackSeq: number) => {
      const { scratch } = stubScratch();
      const P = createPainter(scratch);
      const st = stageOf("player");
      const rects = keep(st);
      P.restart(st, { cover, trackSeq }, rects);
      for (let i = 0; i < 40; i++) P.mark(rects, null, 0.6, 0);
      return P.wet.map((m) => [m.x, m.y, m.L]);
    };
    expect(run(2)).toEqual(run(2));
    expect(run(3)).not.toEqual(run(2));
  });

  it("restarts reseeded, so a layout change on one track paints the same picture again", () => {
    const { scratch } = stubScratch();
    const P = createPainter(scratch);
    const st = stageOf("ambient-side");
    const rects = keep(st);
    P.restart(st, { cover, trackSeq: 5 }, rects);
    const first = P.laid;
    for (let i = 0; i < 30; i++) P.mark(rects, null, 0.6, 0);
    P.restart(st, { cover, trackSeq: 5 }, rects);
    expect(P.laid).toBe(first);
    expect(P.wet).toEqual([]);
  });

  it("never centres a stroke inside the words", () => {
    const { scratch } = stubScratch();
    const P = createPainter(scratch);
    const st = stageOf("ambient");
    const rects = keep(st);
    P.restart(st, { cover, trackSeq: 0 }, rects);
    for (let i = 0; i < 600; i++) {
      P.mark(rects, null, 0.4, 0);
      const m = P.wet[P.wet.length - 1];
      expect(gap(rects, m.x, m.y, ["text"])).toBeGreaterThanOrEqual(6);
    }
  });
});
