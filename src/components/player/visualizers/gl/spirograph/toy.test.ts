// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { HOLES, RATIOS, layToy, penAt, pickRatio, spin, wheelAt } from "./toy";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function roomOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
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

// A lyric box across the middle of the stage.
const LYRICS: VisRect[] = [[240, 300, 800, 120]];

const cases: [string, ReturnType<typeof roomOf>][] = [
  ...LAB_LAYOUT_IDS.map((id): [string, ReturnType<typeof roomOf>] => [id, roomOf(id)]),
  ["ambient lyrics", roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, ...LYRICS])],
  ["ambient-side lyrics", roomOf("ambient-side", LYRICS)],
];

describe("pickRatio", () => {
  it("returns the listed ratio whose share is nearest the one asked for", () => {
    for (const [n, d] of RATIOS) expect(pickRatio(n / d)).toEqual([n, d]);
    expect(pickRatio(0.4)).toEqual([2, 5]);
    expect(pickRatio(0.26)).toEqual([4, 15]);
  });

  it("falls to the ends of the list outside it", () => {
    expect(pickRatio(0)).toEqual([2, 15]);
    expect(pickRatio(1)).toEqual([4, 9]);
  });

  it("is never farther from the share than any other listed ratio", () => {
    for (let want = 0.05; want < 0.6; want += 0.013) {
      const [n, d] = pickRatio(want);
      for (const [a, b] of RATIOS) expect(Math.abs(n / d - want)).toBeLessThanOrEqual(Math.abs(a / b - want) + 1e-12);
    }
  });
});

describe("layToy", () => {
  it.each(cases)("sizes a wheel from a listed ratio of a ring that fits the room (%s)", (_, L) => {
    const T = layToy(L);
    if (T.rack) return;
    expect(T.R).toBeGreaterThan(40);
    expect(T.cx - T.R).toBeGreaterThanOrEqual(L.b.x0);
    expect(T.cx + T.R).toBeLessThanOrEqual(L.b.x1);
    expect(T.cy - T.R).toBeGreaterThanOrEqual(L.b.y0);
    expect(T.cy + T.R).toBeLessThanOrEqual(L.b.y1);
    expect(RATIOS.some(([n, d]) => Math.abs(T.r / T.R - n / d) < 1e-9)).toBe(true);
  });

  // A centered ring passes behind the narrow blocks tucked about the cover, under the veil; only the corner place
  // takes the largest clear circle.
  it.each(cases)("keeps a corner ring off the hard rects (%s)", (_, L) => {
    const T = layToy(L);
    if (T.rack || L.center) return;
    for (const q of L.hard) {
      const d = Math.hypot(Math.max(q[0] - T.cx, 0, T.cx - q[0] - q[2]), Math.max(q[1] - T.cy, 0, T.cy - q[1] - q[3]));
      expect(d, `${q}`).toBeGreaterThanOrEqual(T.R);
    }
  });

  it("goes to a rack round a block of words that holds the middle", () => {
    const L = roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, ...LYRICS]);
    const T = layToy(L);
    expect(T.rack).not.toBeNull();
    expect(T.r).toBeGreaterThanOrEqual(16);
    expect(T.r).toBeLessThanOrEqual(64);
  });

  it("keeps the outer pen inside the room all the way round the rack", () => {
    const L = roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, ...LYRICS]);
    const T = layToy(L);
    for (let a = 0; a < 40; a += 0.05) {
      const [x, y] = penAt(T, 0, a, HOLES[0]);
      expect(x).toBeGreaterThan(L.b.x0);
      expect(x).toBeLessThan(L.b.x1);
      expect(y).toBeGreaterThan(L.b.y0);
      expect(y).toBeLessThan(L.b.y1);
    }
  });
});

describe("wheelAt", () => {
  it("closes each figure after the numerator of its ratio in turns", () => {
    for (const [n, d] of RATIOS) {
      const T = { cx: 300, cy: 200, R: 180, r: (180 * n) / d, rack: null };
      for (let j = 0; j < 3; j++) {
        const a = penAt(T, j, 0.7, HOLES[j]);
        const b = penAt(T, j, 0.7 + Math.PI * 2 * n, HOLES[j]);
        expect(b[0]).toBeCloseTo(a[0], 6);
        expect(b[1]).toBeCloseTo(a[1], 6);
      }
    }
  });

  it("runs the wheel round the rack without a jump, corners included", () => {
    const T = layToy(roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, ...LYRICS]));
    const step = 0.01;
    // The wheel centre runs round a bend at the radius of the wheel and the corner together.
    const reach = (T.rack!.rho + T.r) / T.rack!.rho;
    let prev = wheelAt(T, 0);
    for (let a = step; a < 30; a += step) {
      const w = wheelAt(T, a);
      expect(Math.hypot(w[0] - prev[0], w[1] - prev[1])).toBeLessThan(step * 150 * reach * 1.05);
      expect(Math.abs(w[2] - prev[2])).toBeLessThan(step * spin(T) * reach * 1.05);
      prev = w;
    }
  });
});
