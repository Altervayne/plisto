// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { clusters, luma, mixPaints, toned } from "./paints";

const cells = (list: number[][]) => ({ rgb: Float32Array.from(list.flat()) });
const spread = (c: readonly number[]) => Math.max(...c) - Math.min(...c);

describe("toned", () => {
  it("keeps the hue and lands on the tone", () => {
    const c = toned([200, 60, 40], 90);
    expect(luma(c)).toBeCloseTo(90, 0);
    expect(c[0]).toBeGreaterThan(c[1]);
    expect(c[1]).toBeGreaterThan(c[2]);
  });

  it("gives up chroma before it clips", () => {
    expect(Math.max(...toned([30, 30, 240], 200))).toBeLessThanOrEqual(250.001);
  });
});

describe("mixPaints", () => {
  it("finds the colours of a cover, a small accent included", () => {
    const g = cells([...Array.from({ length: 60 }, () => [20, 60, 160]), ...Array.from({ length: 4 }, () => [230, 90, 30])]);
    expect(clusters(g.rgb, 4).length).toBeGreaterThanOrEqual(2);
    const p = mixPaints(g);
    const pair = [p.loud, p.second];
    expect(pair.some((c) => c[0] > c[2])).toBe(true);
    expect(pair.some((c) => c[2] > c[0])).toBe(true);
  });

  it("gives a grey cover a grey mural that still has a light and a dark", () => {
    const p = mixPaints(cells(Array.from({ length: 64 }, (_, i) => [100 + (i % 9), 100 + (i % 9), 100 + (i % 9)])));
    for (const c of Object.values(p)) expect(spread(c)).toBeLessThan(6);
    expect(luma(p.pale) - luma(p.dark)).toBeGreaterThan(120);
    expect(Math.abs(luma(p.loud) - luma(p.second))).toBeGreaterThan(20);
  });
});
