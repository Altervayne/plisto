// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { pickWindow } from "./window";
import { makeGrid } from "../shared/coverPlay";

// -- Type Imports --
import type { Lettering } from "../shared/coverPlay";

/** A smooth two-colour cover, the same everywhere but for a gentle gradient. */
function cover(n: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p = (j * n + i) * 4;
      const k = 0.5 + 0.5 * Math.sin((i + j) * 0.2);
      px[p] = 40 + 180 * k;
      px[p + 1] = 60;
      px[p + 2] = 220 - 160 * k;
      px[p + 3] = 255;
    }
  }
  return px;
}

/** A lettering field with words over the left `share` of the cover. */
function lettering(share: number): Lettering {
  const S = 256;
  const zone = new Float32Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) zone[j * S + i] = i < S * share ? 1 : 0;
  return { size: S, zone, ink: new Float32Array(S * S), any: share > 0 ? 1 : 0, inkRgb: null, groundRgb: null };
}

describe("pickWindow", () => {
  const g = makeGrid(cover(96), 96, 96, 96);
  const fine = makeGrid(cover(192), 192, 192, 192);

  it("keeps the window inside the cover", () => {
    const [u, v, dir] = pickWindow(g, fine, lettering(0));
    expect(u).toBeGreaterThanOrEqual(0.36);
    expect(u).toBeLessThanOrEqual(0.64 + 1e-3);
    expect(v).toBeGreaterThanOrEqual(0.36);
    expect(v).toBeLessThanOrEqual(0.64 + 1e-3);
    expect(dir).toBeGreaterThanOrEqual(0);
    expect(dir).toBeLessThan(Math.PI * 2);
  });

  it("moves the window away from lettering", () => {
    const [u] = pickWindow(g, fine, lettering(0.25));
    expect(u).toBeGreaterThan(0.55);
  });
});
