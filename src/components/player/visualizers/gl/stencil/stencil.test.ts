// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createStencilCut, CUT_SIZE } from "./cut";
import { createPrinter } from "./printer";
import { layoutPrints } from "./wall";
import { keep, rng } from "../shared/paint";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { PaintRect, Scratch } from "../shared/paint";

// A 2D context that records the calls it is asked for and draws nothing. Pixel reads return a brightness ramp, and the
// pixels put on a canvas are kept so a test can count them.
function stubScratch() {
  const log: string[] = [];
  const puts: Uint8ClampedArray[] = [];
  const make = (w: number, h: number) => {
    const ctx: Record<string | symbol, unknown> = {
      getImageData: (_x: number, _y: number, iw: number, ih: number) => {
        const data = new Uint8ClampedArray(iw * ih * 4);
        for (let i = 0; i < iw * ih; i++) data.fill(Math.floor((i * 255) / (iw * ih)), i * 4, i * 4 + 3);
        return { data };
      },
      createImageData: (iw: number, ih: number) => ({ data: new Uint8ClampedArray(iw * ih * 4) }),
      putImageData: (img: { data: Uint8ClampedArray }) => {
        puts.push(img.data);
      },
      createLinearGradient: () => ({ addColorStop: () => {} }),
    };
    const proxy = new Proxy(ctx, {
      get: (t, p) => (p in t ? t[p] : (...a: unknown[]) => void log.push(`${String(p)}:${a.map((v) => (typeof v === "number" ? v.toFixed(3) : typeof v)).join(",")}`)),
      set: () => true,
    });
    return { width: w, height: h, getContext: () => proxy } as unknown as OffscreenCanvas;
  };
  return { scratch: make as Scratch, log, puts };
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
const touches = (c: { x: number; y: number }, S: number, k: PaintRect) => c.x < k.x + k.w && c.x + S > k.x && c.y < k.y + k.h && c.y + S > k.y;

describe("the Stencil cut", () => {
  it("cuts the mid tones wider than the shadows, the shadows inside them", () => {
    const { scratch, puts } = stubScratch();
    createStencilCut(scratch).read(cover, [[200, 100, 80], [40, 80, 150], [70, 70, 90]]);
    const alpha = (d: Uint8ClampedArray) => d.filter((_, i) => i % 4 === 3 && d[i] === 255);
    expect(puts.length).toBeGreaterThanOrEqual(3);
    const [, mid, key] = puts.slice(-3);
    const n = CUT_SIZE * CUT_SIZE;
    expect(alpha(mid).length / n).toBeCloseTo(0.7, 1);
    expect(alpha(key).length / n).toBeCloseTo(0.36, 1);
    for (let i = 0; i < n; i++) if (key[i * 4 + 3]) expect(mid[i * 4 + 3]).toBe(255);
  });
});

describe("the print places", () => {
  it("keep clear of the words and the controls in every layout, nearest the cover first", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const rects = keep(st);
      const { size, cells } = layoutPrints(st, rects, rng(23));
      expect(cells.length).toBeGreaterThan(4);
      for (const c of cells) for (const k of rects) if (k.kind === "text" || k.kind === "control") expect(touches(c, size, k)).toBe(false);
      for (let i = 1; i < cells.length; i++) expect(cells[i].d).toBeGreaterThanOrEqual(cells[i - 1].d);
    }
  });

  it("keep clear of a long two-line title and a lyric box", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const mid = st.w / 2;
      const extra: PaintRect[] = [
        { x: mid - 300, y: st.h * 0.3, w: 600, h: 120, kind: "text" },
        { x: mid - 240, y: st.h * 0.55, w: 480, h: 150, kind: "text" },
      ];
      const rects = [...keep(st), ...extra];
      const { size, cells } = layoutPrints(st, rects, rng(23));
      for (const c of cells) for (const k of extra) expect(touches(c, size, k)).toBe(false);
    }
  });
});

describe("the Stencil printer", () => {
  const start = (trackSeq: number) => {
    const { scratch, log } = stubScratch();
    const P = createPrinter(scratch);
    const st = stageOf("player");
    P.restart(st, { cover, trackSeq }, keep(st));
    return { P, log, st };
  };

  it("lays the same part-made picture for a track and another for the next", () => {
    const a = start(0);
    const b = start(0);
    const c = start(1);
    expect(a.log.length).toBeGreaterThan(200);
    expect(a.log).toEqual(b.log);
    expect(a.log).not.toEqual(c.log);
  });

  it("sprays a pass over three frames, and a print takes three passes", () => {
    const { P, log, st } = start(0);
    const rects = keep(st);
    const base = log.length;
    P.step(rects, 0.016, false, 0);
    expect(log.length).toBe(base);
    P.next(0);
    P.step(rects, 0.016, false, 0);
    const one = log.length - base;
    expect(one).toBeGreaterThan(0);
    P.step(rects, 0.016, false, 0);
    P.step(rects, 0.016, false, 0);
    const three = log.length - base;
    P.step(rects, 0.016, false, 0);
    expect(log.length - base).toBe(three);
    expect(three).toBeGreaterThanOrEqual(one * 3 - 40);
  });

  it("leaves a run only on a heavy beat after the colour block", () => {
    const { P, log, st } = start(0);
    const rects = keep(st);
    const arcs = () => log.filter((l) => l.startsWith("lineTo")).length;
    P.next(0.9);
    P.step(rects, 0.016, false, 0);
    const none = arcs();
    P.next(0.9);
    P.step(rects, 0.016, false, 0);
    expect(arcs()).toBeGreaterThan(none);
    const calm = start(0);
    const before = calm.log.filter((l) => l.startsWith("lineTo")).length;
    for (let i = 0; i < 6; i++) {
      calm.P.next(0);
      calm.P.step(keep(calm.st), 0.016, false, 0);
    }
    expect(calm.log.filter((l) => l.startsWith("lineTo")).length).toBe(before);
  });
});
