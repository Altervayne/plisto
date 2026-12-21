// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { LOTS, YARN_COUNT } from "./dyes";
import { paintRow, threadTable } from "./threads";

// -- Type Imports --
import type { Draft } from "./draft";

const N = 6;
const draft: Draft = { ends: N, passes: 2, yarn: new Uint8Array(N * 2).fill(3), band: new Uint8Array(N * 2), slit: new Uint8Array(N * 2) };
draft.yarn.set([4, 4, 4], 3);
draft.slit[3] = 1;
const lots = new Float32Array(YARN_COUNT * LOTS * 3).fill(200);
const ink = { lots, wool: [100, 100, 100], gap: [9, 9, 9], ink: 0.5 };

function row(end: number, r: number, bare: boolean, x0 = 0, w = N * end) {
  const t = threadTable(end, 2);
  const out = new Uint8ClampedArray(w * 2 * 4);
  paintRow(out, w, x0, r, 2, draft, t, ink, () => 1, () => 0, bare);
  return out;
}

describe("threads", () => {
  it("fills every pixel of a woven row, clipped at the stage edges", () => {
    for (const out of [row(5, 0, false), row(5, 3, false, -3, 24)]) {
      for (let p = 3; p < out.length; p += 4) expect(out[p]).toBe(255);
    }
  });

  it("opens a dark line at a slit", () => {
    const cut = row(5, 1, false)[15 * 4];
    draft.slit[3] = 0;
    const whole = row(5, 1, false)[15 * 4];
    draft.slit[3] = 1;
    expect(cut).toBeLessThan(whole * 0.7);
  });

  it("leaves gaps between bare warp threads", () => {
    const out = row(5, 0, true);
    expect(out[0]).toBe(9);
    expect(out[2 * 4]).toBeGreaterThan(50);
  });

  it("paints the same row the same way each time", () => {
    expect(Array.from(row(7, 5, false))).toEqual(Array.from(row(7, 5, false)));
  });
});
