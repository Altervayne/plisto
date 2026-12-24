// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { crownOf, stepStand } from "./relief";

// -- Type Imports --
import type { Cast } from "./cast";

/** A cast of one height all over. */
const flat = (n: number, h: number): Cast => ({ n, rgb: new Uint8ClampedArray(n * n * 4), hgt: new Float32Array(n * n).fill(h) });

describe("crownOf", () => {
  it("is the top of the tile at rest, and rises with the lift as far as the buffer goes", () => {
    const n = 16;
    const up = 6;
    expect(crownOf(flat(n, 1), new Float32Array(n), up, 3)).toBe(up);
    expect(crownOf(flat(n, 1), new Float32Array(n).fill(4), up, 3)).toBe(up - 4);
    expect(crownOf(flat(n, 1), new Float32Array(n).fill(40), up, 3)).toBe(0);
  });
});

describe("stepStand", () => {
  it("lies flat in a still and after a long pause, and eases in while playing", () => {
    let paused = 1;
    for (let i = 0; i < 600; i++) paused = stepStand(paused, false, false, 1 / 60);
    expect(paused).toBeLessThan(0.001);
    expect(stepStand(1, true, true, 1 / 60)).toBe(0);
    const one = stepStand(0, true, false, 1 / 60);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(0.1);
  });
});
