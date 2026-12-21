// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { makeGrid } from "../shared/coverPlay";
import { finishFor } from "./finish";

const N = 32;
const cover = (at: (x: number) => [number, number, number]) => {
  const d = new Uint8ClampedArray(N * N * 4);
  for (let i = 0; i < N * N; i++) d.set([...at(i % N), 255], i * 4);
  return makeGrid(d, N, N, N);
};

describe("finishFor", () => {
  it("stains in the cover's main colour and keeps the leaf a warm metal", () => {
    const f = finishFor(cover(() => [20, 60, 200]));
    expect(f.stain[2]).toBeGreaterThan(f.stain[0] * 2);
    expect(f.leaf[0]).toBeGreaterThan(f.leaf[2]);
  });

  it("leans the leaf toward a warm accent", () => {
    const plain = finishFor(cover(() => [20, 60, 200]));
    const pink = finishFor(cover((x) => (x < 8 ? [240, 150, 180] : [20, 60, 200])));
    expect(pink.leaf[2]).toBeGreaterThan(plain.leaf[2]);
  });

  it("gives a gray cover ebony and gold, with every channel in range", () => {
    for (const v of [0, 128, 255]) {
      const f = finishFor(cover(() => [v, v, v]));
      expect(Math.max(...f.stain) - Math.min(...f.stain)).toBeLessThan(0.03);
      for (const c of [...f.stain, ...f.leaf]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
    }
  });
});
