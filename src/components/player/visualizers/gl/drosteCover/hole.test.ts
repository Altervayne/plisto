// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { makeGrid } from "../shared/coverPlay";
import { HOLE_GRID, holeFor } from "./hole";
import type { Lettering } from "../shared/coverPlay";

const N = 64;

const paint = (at: (x: number, y: number) => number) => {
  const d = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const v = at(x, y);
      d.set([v, v, v, 255], (y * N + x) * 4);
    }
  }
  return d;
};

const noText = (zone?: (u: number, v: number) => number): Lettering => {
  const z = new Float32Array(256 * 256);
  if (zone) for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) z[j * 256 + i] = zone((i + 0.5) / 256, (j + 0.5) / 256);
  return { size: 256, zone: z, ink: new Float32Array(256 * 256), any: zone ? 1 : 0, inkRgb: null, groundRgb: null };
};

// A seeded LCG for the busy half.
const lcg = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

describe("holeFor", () => {
  it("hangs the copy on the calm side of a cover busy on the other", () => {
    const rnd = lcg(7);
    const busyLeft = makeGrid(paint((x) => (x < N / 2 ? rnd() * 255 : 128)), N, HOLE_GRID, HOLE_GRID);
    expect(holeFor(busyLeft, noText())[0]).toBeGreaterThan(0.2);
    const busyTop = makeGrid(paint((_, y) => (y < N / 2 ? rnd() * 255 : 128)), N, HOLE_GRID, HOLE_GRID);
    expect(holeFor(busyTop, noText())[1]).toBeGreaterThan(0.2);
  });

  it("keeps off lettering on a flat cover", () => {
    const flat = makeGrid(paint(() => 128), N, HOLE_GRID, HOLE_GRID);
    const free = holeFor(flat, noText());
    // With nothing to avoid it leans to the lower right, off the middle.
    expect(free[0]).toBeGreaterThan(0);
    expect(free[1]).toBeGreaterThan(0);
    const [hx, hy] = holeFor(flat, noText((u, v) => (u > 0.5 && v > 0.5 ? 1 : 0)));
    expect(hx > 0 && hy > 0).toBe(false);
  });
});
