// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { NUT_COUNT } from "./layout";
import { createPalettePainter, WET_MAX } from "./painter";
import { nutLevel } from "./shine";
import { gap, keep } from "../shared/paint";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Scratch } from "../shared/paint";
import type { TendSignal } from "./painter";

// A 2D context that records the strokes it is asked for and draws nothing.
function stubScratch(): { scratch: Scratch; strokes: () => number } {
  let strokes = 0;
  const make = (w: number, h: number) => {
    const ctx: Record<string | symbol, unknown> = {
      stroke: () => {
        strokes++;
      },
      fill: () => {
        strokes++;
      },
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

const bands = (v: (i: number) => number) => Float32Array.from({ length: 24 }, (_, i) => v(i));
const signal = (over: Partial<TendSignal> = {}): TendSignal => ({ drive: 1, bands: bands(() => 0.2), loudness: 0.6, beat: 0, beatWeight: 0, ...over });
const frame = (dt = 1 / 60) => ({ dt, playing: true });

describe("nutLevel", () => {
  it("reads the two bands of a nut while the reaction is live", () => {
    const b = bands((i) => (i === 4 ? 0.2 : i === 5 ? 0.6 : 0));
    expect(nutLevel(true, b, 0.5, 2)).toBeCloseTo(0.4);
  });

  it("ignores the bands under Calm and follows the loudness at a fixed share per nut", () => {
    const quiet = bands(() => 0);
    const loud = bands((i) => (i % 3) / 3);
    for (let i = 0; i < NUT_COUNT; i++) {
      expect(nutLevel(false, quiet, 0.5, i)).toBe(nutLevel(false, loud, 0.5, i));
      expect(nutLevel(false, loud, 0.5, i)).toBeGreaterThan(0.5 * 0.3 - 1e-9);
      expect(nutLevel(false, loud, 0.5, i)).toBeLessThan(0.5 * 0.8 + 1e-9);
      expect(nutLevel(false, loud, 0.8, i)).toBeGreaterThan(nutLevel(false, loud, 0.5, i));
    }
  });
});

describe("the Palette painter", () => {
  it("lays twelve nuts or as many as fit, clear of the words and controls, and pools to mix in, on every layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const { scratch } = stubScratch();
      const P = createPalettePainter(scratch);
      const st = stageOf(id);
      const rects = keep(st);
      P.restart(st, { trackSeq: 0 }, rects);
      expect(P.nuts.length, id).toBeGreaterThanOrEqual(8);
      expect(P.nuts.length, id).toBeLessThanOrEqual(NUT_COUNT);
      expect(P.spots.length, id).toBeGreaterThanOrEqual(1);
      for (const n of P.nuts) expect(gap(rects, n.x, n.y, ["text", "control", "tile"]), id).toBeGreaterThanOrEqual(40);
      expect(P.wet).toEqual([]);
      expect(P.knife).toBeNull();
    }
  });

  it("keeps the wet list bounded over a long song", () => {
    const { scratch } = stubScratch();
    const P = createPalettePainter(scratch);
    const st = stageOf("ambient");
    const rects = keep(st);
    P.restart(st, { trackSeq: 0 }, rects);
    for (let i = 0; i < 300; i++) {
      P.mixAt(rects, 0.5);
      expect(P.wet.length).toBeLessThanOrEqual(WET_MAX);
    }
    expect(P.wet).toHaveLength(WET_MAX);
  });

  it("works a different pool on each beat, in every pool in turn", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const { scratch } = stubScratch();
      const P = createPalettePainter(scratch);
      const st = stageOf(id);
      const rects = keep(st);
      P.restart(st, { trackSeq: 0 }, rects);
      const n = P.spots.length;
      const at: [number, number][] = [];
      for (let i = 0; i < n * 2; i++) {
        P.mixAt(rects, 0.5);
        at.push(P.wet[P.wet.length - 1].a);
      }
      // Pools stand at least 84 px apart and a stir wanders 26 px, so a different pool is over 40 px away.
      if (n > 1) for (let i = 1; i < at.length; i++) expect(Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]), id).toBeGreaterThan(40);
      const visited = new Set(at.map((a) => `${Math.round(a[0] / 40)},${Math.round(a[1] / 40)}`));
      expect(visited.size, id).toBeGreaterThanOrEqual(Math.min(n, 3));
    }
  });

  it("repeats a picture for the same track and starts another for the next", () => {
    const run = (trackSeq: number) => {
      const { scratch } = stubScratch();
      const P = createPalettePainter(scratch);
      const st = stageOf("player");
      const rects = keep(st);
      P.restart(st, { trackSeq }, rects);
      for (let i = 0; i < 6; i++) P.mixAt(rects, 0.5);
      return P.wet.map((m) => [m.a[0], m.a[1]]);
    };
    expect(run(2)).toEqual(run(2));
    expect(run(3)).not.toEqual(run(2));
  });
});

describe("a Calm palette", () => {
  // Plays the same frames over bands that differ and returns what was drawn and how each nut reads.
  const play = (drive: number, band: (i: number, k: number) => number, secs = 6) => {
    const { scratch, strokes } = stubScratch();
    const P = createPalettePainter(scratch);
    const st = stageOf("player");
    const rects = keep(st);
    P.restart(st, { trackSeq: 0 }, rects);
    const base = strokes();
    for (let k = 0; k < secs * 60; k++) P.tend(rects, frame(), signal({ drive, bands: bands((i) => band(i, k)), loudness: 0.5 + 0.2 * Math.sin(k / 50) }));
    return { drawn: strokes() - base, lvl: Array.from(P.lvl), cool: Array.from(P.cool) };
  };
  const loud = (i: number, k: number) => 0.5 + 0.5 * Math.sin(i * 1.7 + k * 0.4);
  const flat = () => 0;

  it("reads nothing from the bands: any bands give the same levels and the same marks", () => {
    expect(play(0, loud)).toEqual(play(0, flat));
  });

  it("still takes a slow drag now and then, and pulls from the bands only while live", () => {
    expect(play(0, flat).drawn).toBeGreaterThan(0);
    expect(play(1, loud).lvl).not.toEqual(play(1, flat).lvl);
  });

  it("stirs nothing on a beat", () => {
    const { scratch } = stubScratch();
    const P = createPalettePainter(scratch);
    const st = stageOf("player");
    const rects = keep(st);
    P.restart(st, { trackSeq: 0 }, rects);
    P.tend(rects, frame(), signal({ drive: 0, beat: 1, beatWeight: 1 }));
    expect(P.wet).toEqual([]);
    P.tend(rects, frame(), signal({ drive: 1, beat: 1, beatWeight: 1 }));
    expect(P.wet).toHaveLength(1);
  });
});
