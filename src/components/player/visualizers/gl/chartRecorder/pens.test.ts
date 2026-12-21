// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { LANES, layChart, laneY } from "./layout";
import { tipOf } from "./paper";
import { HISTORY, createChartPens, stepPens } from "./pens";
import { fitGeometry } from "../renderer";
import { analogBands } from "../shared/analog";
import { mockStage } from "../shared/mockStage";
import { restSignal } from "../../../../../state/player/visualSignal";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function layoutOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return layChart(mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, { light: false, ambient: isAmbientLayout(id), palette: new Float32Array(9), ground: [0, 0, 0] }));
}

// Travel wide enough that no stop is met.
const FREE = Array.from({ length: LANES }, (): [number, number] => [-0.15, 1.15]);

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function noisy(r: () => number, drive: number): VisualSignal {
  const sig = restSignal();
  sig.bands = Float32Array.from({ length: 24 }, r);
  sig.drive = drive;
  sig.loudness = 0.6;
  if (drive > 0) {
    sig.beat = r() < 0.1 ? r() : 0;
    sig.beatWeight = r();
  }
  return sig;
}

const frame = (sig: VisualSignal, o: Partial<{ playing: boolean; still: boolean; trackSeq: number }> = {}) => ({
  sig,
  dt: 1 / 60,
  playing: true,
  still: false,
  trackSeq: 0,
  ...o,
});

describe("stepPens", () => {
  it("overshoots a step and rings back to it", () => {
    const p = createChartPens();
    const sig = restSignal();
    sig.drive = 1;
    sig.loudness = 0.2;
    stepPens(p, frame(sig), analogBands(sig), FREE);
    sig.loudness = 0.8;
    let top = 0;
    for (let i = 0; i < 240; i++) {
      stepPens(p, frame(sig), analogBands(sig), FREE);
      top = Math.max(top, p.pen[3]);
    }
    expect(top).toBeGreaterThan(0.85);
    expect(p.pen[3]).toBeCloseTo(0.8, 2);
  });

  it("writes the same paper under Calm whatever the bands and beats do", () => {
    const run = (seed: number) => {
      const r = lcg(seed);
      const p = createChartPens();
      for (let i = 0; i < 300; i++) {
        const sig = noisy(r, 0);
        sig.beat = r();
        stepPens(p, frame(sig), analogBands(sig), FREE);
      }
      return [Array.from(p.pen), p.ev, p.off, Array.from(p.hist[0].slice(0, 200)), Array.from(p.hist[4].slice(0, 200))];
    };
    expect(run(1)).toEqual(run(2));
  });

  it("holds the paper while paused and starts a fresh chart on a new track", () => {
    const p = createChartPens();
    const r = lcg(5);
    for (let i = 0; i < 60; i++) stepPens(p, frame(noisy(r, 1)), analogBands(noisy(r, 1)), FREE);
    const off = p.off;
    expect(off).toBeGreaterThan(50);
    stepPens(p, frame(noisy(r, 1), { playing: false }), analogBands(noisy(r, 1)), FREE);
    expect(p.off).toBe(off);
    stepPens(p, frame(noisy(r, 1), { trackSeq: 1 }), analogBands(noisy(r, 1)), FREE);
    expect(p.off).toBeLessThan(2);
  });

  it("writes the same full, moving paper on every still", () => {
    const L = layoutOf("player");
    const run = () => {
      const p = createChartPens();
      const sig = restSignal();
      stepPens(p, frame(sig, { still: true }), analogBands(sig), L.stops);
      return p;
    };
    const a = run();
    expect(a.off).toBeGreaterThanOrEqual(HISTORY);
    expect(a.hist).toEqual(run().hist);
    for (let k = 0; k < LANES; k++) {
      const h = Array.from(a.hist[k]);
      expect(Math.max(...h) - Math.min(...h)).toBeGreaterThan(0.1);
    }
    expect(Math.max(...a.hist[LANES])).toBeGreaterThan(0.3);
  });

  for (const id of LAB_LAYOUT_IDS) {
    it(`keeps every tip on the paper through a quiet passage and a loud jump on ${id}`, () => {
      const L = layoutOf(id);
      const p = createChartPens();
      const sig = restSignal();
      sig.drive = 1;
      const check = () => {
        for (let k = 0; k < LANES; k++) {
          const y = laneY(L, k) - tipOf(L, k, p.at[k])[1];
          expect(y).toBeGreaterThanOrEqual(L.top);
          expect(y).toBeLessThanOrEqual(L.bot);
        }
      };
      for (let i = 0; i < 400; i++) {
        sig.loudness = i < 200 ? 0.02 : 1;
        sig.bands = new Float32Array(24).fill(i < 200 ? 0 : 1);
        stepPens(p, frame(sig), analogBands(sig), L.stops);
        check();
      }
    });
  }
});
