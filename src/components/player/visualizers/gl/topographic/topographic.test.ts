// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { topoLight, traceContours } from "./contours";
import { BANDS, CELL, STEP, buildLand, composeField, landUnit, makePeaks } from "./land";
import { createTopoMotion, stepTopo } from "./motion";
import { stageBox } from "../shared/rings";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { TopoSignal } from "./motion";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

// A canvas that only hands out pixel data: the land builds a tint image and no test draws it.
const scratch = (w: number, h: number) =>
  ({ width: w, height: h, getContext: () => ({ createImageData: (iw: number, ih: number) => ({ data: new Uint8ClampedArray(iw * ih * 4) }) }) }) as unknown as OffscreenCanvas;

// A stage for a lab layout, with the hush rects of the layout unless others are given.
function stageOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
}

const sig = (level: number, beat = 0, loudness = 0.5): TopoSignal => ({ bands: new Float32Array(BANDS).fill(level), beat, beatWeight: 0, loudness });

const segments = (buckets: number[][]) => buckets.reduce((n, b) => n + (b ? b.length / 4 : 0), 0);

describe("makePeaks", () => {
  it("puts neighbouring bands far apart on the sheet", () => {
    const p = makePeaks();
    expect(p).toHaveLength(BANDS);
    for (let i = 1; i < BANDS; i++) expect(Math.hypot(p[i].u - p[i - 1].u, p[i].v - p[i - 1].v)).toBeGreaterThan(0.15);
  });
});

describe("stepTopo", () => {
  const stage = stageOf("player");
  const box = stageBox(stage);
  const unit = landUnit(stage);

  it("lands on the signal on its first step, so a still shows the song", () => {
    const m = createTopoMotion();
    const peaks = makePeaks();
    stepTopo(m, peaks, sig(0.8, 0, 1), 0, 0, box, unit);
    expect(m.land).toBeCloseTo(1.2);
    expect(peaks[0].a).toBeGreaterThan(0.8);
  });

  it("raises a summit with its band, bass higher than treble at the same level", () => {
    const m = createTopoMotion();
    const peaks = makePeaks();
    for (let i = 0; i < 120; i++) stepTopo(m, peaks, sig(0.7), 1 / 60, i / 60, box, unit);
    expect(peaks[0].a).toBeGreaterThan(peaks[BANDS - 1].a);
    expect(peaks[0].s).toBeGreaterThan(peaks[BANDS - 1].s);
  });

  it("heaves on a beat and settles back, and reads nothing without one", () => {
    const m = createTopoMotion();
    const peaks = makePeaks();
    stepTopo(m, peaks, sig(0.5), 1 / 60, 0, box, unit);
    expect(m.env).toBe(0);
    stepTopo(m, peaks, sig(0.5, 1), 1 / 60, 0, box, unit);
    expect(m.env).toBeGreaterThan(0.1);
    for (let i = 0; i < 90; i++) stepTopo(m, peaks, sig(0.5), 1 / 60, 0, box, unit);
    expect(m.env).toBeLessThan(0.01);
  });
});

describe("the land", () => {
  const peaks = makePeaks();
  const m = createTopoMotion();

  it("keeps the line count through the heave", () => {
    const stage = stageOf("player");
    const land = buildLand(stage, scratch);
    stepTopo(m, peaks, sig(0.6, 0, 0.7), 0, 0, stageBox(stage), landUnit(stage));
    composeField(land, peaks);
    const still: number[][] = [];
    const heaved: number[][] = [];
    traceContours(land, m.land, 0, still);
    traceContours(land, m.land, 0.9 * STEP * 1.2, heaved);
    const a = segments(still);
    expect(a).toBeGreaterThan(500);
    expect(Math.abs(segments(heaved) - a) / a).toBeLessThan(0.06);
  });

  it("draws no line under a block of words", () => {
    const words: VisRect[] = [[300, 300, 400, 120]];
    const stage = stageOf("ambient", words);
    const land = buildLand(stage, scratch);
    stepTopo(m, peaks, sig(0.9, 0, 1), 0, 0, stageBox(stage), landUnit(stage));
    composeField(land, peaks);
    const buckets: number[][] = [];
    traceContours(land, m.land, 0.5 * STEP, buckets);
    for (const b of buckets) {
      for (let q = 0; b && q < b.length; q += 4) {
        const inside = (x: number, y: number) => x > 300 + CELL && x < 700 - CELL && y > 300 + CELL && y < 420 - CELL;
        expect(inside(b[q], b[q + 1]) && inside(b[q + 2], b[q + 3])).toBe(false);
      }
    }
  });
});

describe("topoLight", () => {
  it("follows the level alone, from a floor to full", () => {
    expect(topoLight(0)).toBeCloseTo(0.32);
    expect(topoLight(1)).toBeCloseTo(1);
    expect(topoLight(restSignal().level)).toBeLessThan(topoLight(0.5));
  });
});
