// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { MODES, createFigure, stepFigure } from "./figure";
import { layPlate, stepPlate } from "./plate";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Figure, FigureSignal } from "./figure";
import type { Plate } from "./plate";
import type { Geometry } from "../kit";
import type { MockRgb } from "../shared/mockStage";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

const PALETTE: MockRgb[] = [[200, 80, 40], [40, 120, 200], [230, 210, 90]];

function roomOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  const st = mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
  return room(st);
}

const sig = (o: Partial<FigureSignal> = {}): FigureSignal => ({ bands: new Float32Array(24).fill(0.3), beat: 0, drive: 1, loudness: 0.6, mid: 0.4, swell: 0.4, ...o });

// The figure's height at a point, worked out directly rather than from the plate's tables.
function height(p: Plate, fg: Figure, x: number, y: number) {
  const [n, m, s] = MODES[fg.mode];
  const a = ((n + fg.bendN) * Math.PI) / 2;
  const b = ((m + fg.bendM) * Math.PI) / 2;
  const u = (x - p.pcx) / p.SX;
  const v = (y - p.pcy) / p.SY;
  return Math.cos(a * u) * Math.cos(b * v) + s * Math.cos(b * u) * Math.cos(a * v);
}

const meanHeight = (p: Plate, fg: Figure) => {
  let sum = 0;
  for (let n = 0; n < p.N; n++) sum += Math.abs(height(p, fg, p.X[n], p.Y[n]));
  return sum / p.N;
};

describe("layPlate", () => {
  const L = roomOf("ambient");

  it("lays the same sand every time", () => {
    const a = layPlate(L, null, PALETTE, createFigure());
    const b = layPlate(L, null, PALETTE, createFigure());
    expect(a.N).toBe(b.N);
    expect(a.X).toEqual(b.X);
    expect(a.Y).toEqual(b.Y);
  });

  it("sizes the sand to the room, within its bounds", () => {
    for (const id of ["player", "player-corner", "ambient-side", "ambient-anchor"] as LabLayoutId[]) {
      const p = layPlate(roomOf(id), null, PALETTE, createFigure());
      expect(p.N).toBeGreaterThanOrEqual(9000);
      expect(p.N).toBeLessThanOrEqual(30000);
    }
  });

  it("leaves the cover and the words bare", () => {
    const p = layPlate(L, null, PALETTE, createFigure());
    const inside = (x: number, y: number) => p.keep.some((k) => x > k[0] && x < k[2] && y > k[1] && y < k[3]);
    let n = 0;
    for (let i = 0; i < p.N; i++) if (inside(p.X[i], p.Y[i])) n++;
    expect(p.keep.length).toBeGreaterThan(0);
    expect(n).toBe(0);
  });

  it("colours a grain from the cover pixel it starts under", () => {
    const G = 64;
    const dust = new Uint8ClampedArray(G * G * 4);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) dust[(j * G + i) * 4] = j < G / 2 ? 250 : 10;
    const p = layPlate(L, dust, PALETTE, createFigure());
    const top = p.room[1] + (p.room[3] - p.room[1]) * 0.25;
    let warm = 0;
    let upper = 0;
    for (let n = 0; n < 2000; n++) {
      if (p.Y[n] < top) {
        upper++;
        if (p.C[n * 3] === 250) warm++;
      }
    }
    expect(upper).toBeGreaterThan(0);
    expect(warm / upper).toBeGreaterThan(0.9);
  });
});

describe("stepPlate", () => {
  const L = roomOf("ambient-side");

  it("gathers the sand on the still lines", () => {
    const fg = createFigure();
    const p = layPlate(L, null, PALETTE, fg);
    // A uniform scatter of the room reads about 0.4 of the figure's range.
    expect(meanHeight(p, fg)).toBeLessThan(0.25);
  });

  it("knocks the sand off its lines on a beat and walks most of it back within half a second", () => {
    // Loud: the shake and the pull of a full loudness.
    const fg = createFigure();
    const p = layPlate(L, null, PALETTE, fg);
    for (let i = 0; i < 60; i++) stepPlate(p, fg, 1 / 60, 3.2, 0, 9);
    const rest = meanHeight(p, fg);
    stepPlate(p, fg, 1 / 60, 3.2, 1, 9);
    for (let i = 0; i < 5; i++) stepPlate(p, fg, 1 / 60, 3.2, 0, 9);
    const knocked = meanHeight(p, fg);
    expect(knocked).toBeGreaterThan(rest * 5);
    for (let i = 0; i < 24; i++) stepPlate(p, fg, 1 / 60, 3.2, 0, 9);
    expect(meanHeight(p, fg)).toBeLessThan(knocked / 2.5);
  });
});

describe("stepFigure", () => {
  it("changes figure when another band has led for a while", () => {
    const fg = createFigure();
    const bands = new Float32Array(24).fill(0.1);
    bands[20] = 1;
    for (let i = 0; i < 120; i++) stepFigure(fg, sig({ bands }), 1 / 60, true);
    expect(fg.mode).toBe(10);
    expect(fg.from).toBe(2);
  });

  it("holds the figure while paused", () => {
    const fg = createFigure();
    const bands = new Float32Array(24).fill(0.1);
    bands[20] = 1;
    for (let i = 0; i < 120; i++) stepFigure(fg, sig({ bands }), 1 / 60, false);
    expect(fg.mode).toBe(2);
  });

  it("knocks only on a live beat", () => {
    expect(stepFigure(createFigure(), sig({ beat: 1 }), 1 / 60, true).knock).toBeGreaterThan(0.4);
    expect(stepFigure(createFigure(), sig({ beat: 1, drive: 0 }), 1 / 60, true).knock).toBe(0);
    expect(stepFigure(createFigure(), sig({ beat: 1 }), 1 / 60, false).knock).toBe(0);
  });

  it("leaves sand loose after a knock and lets it go when the sand is back", () => {
    const fg = createFigure();
    stepFigure(fg, sig({ beat: 1 }), 1 / 60, true);
    for (let i = 0; i < 6; i++) stepFigure(fg, sig(), 1 / 60, true);
    expect(fg.loose).toBeGreaterThan(0.3);
    for (let i = 0; i < 60; i++) stepFigure(fg, sig(), 1 / 60, true);
    expect(fg.loose).toBe(0);
  });
});
