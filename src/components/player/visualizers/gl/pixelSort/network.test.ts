// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { bitonic, run } from "./network";

describe("the sorting network", () => {
  it("sorts every pattern of zeros and ones on 16 lanes, which proves it sorts anything", () => {
    const steps = bitonic(16);
    const keys = new Uint8Array(16);
    const lanes = new Int32Array(16);
    let bad = 0;
    for (let m = 0; m < 65536; m++) {
      for (let i = 0; i < 16; i++) {
        keys[i] = (m >> i) & 1;
        lanes[i] = i;
      }
      run(steps, keys, lanes);
      for (let i = 1; i < 16; i++) if (keys[lanes[i - 1]] > keys[lanes[i]]) bad++;
    }
    expect(bad).toBe(0);
  });

  it("sorts 32 lanes in the 15 steps and 240 comparators such a network takes", () => {
    const steps = bitonic(32);
    expect(steps.length).toBe(15);
    expect(steps.reduce((n, s) => n + s.comps.length, 0)).toBe(240);
    for (let k = 0; k < 200; k++) {
      const keys = Array.from({ length: 32 }, (_, i) => Math.abs(Math.sin(k * 57.3 + i * 12.9)));
      const lanes = Int32Array.from({ length: 32 }, (_, i) => i);
      run(steps, keys, lanes);
      expect(Array.from(lanes, (v) => keys[v])).toEqual([...keys].sort((a, b) => a - b));
    }
  });

  it("never crosses the middle after the last fold, so the halves can part", () => {
    const steps = bitonic(32);
    for (const s of steps.slice(steps.length - 4)) for (const c of s.comps) expect(c.a < 16).toBe(c.b < 16);
  });

  it("gives comparators that share a column spans that do not overlap", () => {
    for (const s of bitonic(32)) {
      for (const p of s.comps) for (const q of s.comps) if (p !== q && p.col === q.col) expect(p.b < q.a || q.b < p.a).toBe(true);
    }
  });
});
