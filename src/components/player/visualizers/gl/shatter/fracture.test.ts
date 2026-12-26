// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { boxOf, centroid, cutExits, fracture, holds, hubDist, planHubs, polyArea, recessOf } from "./fracture";
import { inside } from "./blow";
import { dRect, grow, rng } from "../shared/concrete";

// -- Type Imports --
import type { VisRect } from "../../../../../visRuntime/protocol";

const LAYOUTS: { name: string; tile: VisRect; words: VisRect[]; corner: boolean }[] = [
  { name: "centred", tile: [330, 90, 340, 340], words: [[290, 445, 420, 70], [170, 598, 660, 80]], corner: false },
  { name: "corner", tile: [183, 47, 98, 98], words: [[300, 45, 300, 90], [170, 598, 660, 80]], corner: true },
];

const planOf = (l: (typeof LAYOUTS)[number]) => {
  const keep = l.words.map((q) => grow(q, 9));
  return { w: 1000, h: 680, s: 1, tile: l.tile, hole: recessOf(l.tile, keep), keep, hubs: planHubs(1000, 680, l.tile, keep, l.corner) };
};

describe.each(LAYOUTS)("fracture, $name", (l) => {
  const plan = planOf(l);
  const slabs = fracture(plan, rng(1013));

  it("covers the stage round the recess once", () => {
    const [hx, hy, hw, hh] = plan.hole;
    for (let y = 7.3; y < 680; y += 31) {
      for (let x = 5.7; x < 1000; x += 29) {
        const under = x > hx && x < hx + hw && y > hy && y < hy + hh;
        expect(slabs.filter((q) => inside(q, x, y)).length).toBe(under ? 0 : 1);
      }
    }
    expect(slabs.reduce((a, q) => a + polyArea(q), 0)).toBeCloseTo(1120 * 800 - hw * hh, 0);
  });

  it("breaks into many slabs of mixed size", () => {
    const areas = slabs.map(polyArea).sort((a, b) => a - b);
    expect(slabs.length).toBeGreaterThan(25);
    expect(areas[Math.floor(areas.length * 0.9)] / areas[Math.floor(areas.length * 0.1)]).toBeGreaterThan(2.5);
  });

  it("runs no crack through the words", () => {
    for (const q of slabs) for (const p of q) for (const k of plan.keep) expect(dRect(p[0], p[1], k)).toBeGreaterThan(0);
    expect(slabs.filter((q) => holds(q, plan.keep)).length).toBeLessThanOrEqual(l.words.length);
  });

  it("is the same for the same seed and another for the next", () => {
    expect(fracture(plan, rng(1013))).toEqual(slabs);
    expect(fracture(plan, rng(1990))).not.toEqual(slabs);
  });
});

describe("cutExits", () => {
  it("finds both ends of the five saw cuts, each running out of the panel", () => {
    const exits = cutExits([100, 100, 200, 200]);
    expect(exits.length).toBe(10);
    for (const { p, d } of exits) expect(inside([[100, 100], [300, 100], [300, 300], [100, 300]], p[0] + d[0], p[1] + d[1])).toBe(false);
  });
});

describe("the measures", () => {
  it("reads a square", () => {
    const sq: [number, number][] = [[10, 20], [30, 20], [30, 40], [10, 40]];
    expect(polyArea(sq)).toBe(400);
    expect(centroid(sq)).toEqual([20, 30]);
    expect(boxOf(sq)).toEqual([10, 20, 20, 20]);
  });

  it("reads 1 on an opening's long end", () => {
    expect(hubDist({ x: 0, y: 0, ax: 1, ay: 0, long: 50, wide: 20 }, 50, 0)).toBeCloseTo(1);
    expect(hubDist({ x: 0, y: 0, ax: 1, ay: 0, long: 50, wide: 20 }, 0, 20)).toBeCloseTo(1);
  });
});
