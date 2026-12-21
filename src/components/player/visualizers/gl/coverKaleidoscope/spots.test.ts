// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { REACH, SPOTS, pickSpots } from "./spots";
import { makeGrid } from "../shared/coverPlay";

// -- Type Imports --
import type { Lettering } from "../shared/coverPlay";

const N = 96;

function cover(paint: (u: number, v: number) => [number, number, number]) {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) px.set([...paint(i / N, j / N), 255], (j * N + i) * 4);
  return makeGrid(px, N, N, N);
}

function lettering(at: (u: number, v: number) => number): Lettering {
  const zone = new Float32Array(256 * 256).map((_, k) => at((k % 256) / 256, Math.floor(k / 256) / 256));
  return { size: 256, zone, ink: zone, any: 1, inkRgb: null, groundRgb: null };
}

describe("pickSpots", () => {
  it("keeps every spot's reach on the cover and off the lettering", () => {
    const g = cover((u, v) => [255 * u, 255 * v, 120]);
    const s = pickSpots(g, lettering((_, v) => (v < 0.4 ? 1 : 0)));
    for (let i = 0; i < SPOTS; i++) {
      expect(s.at[i * 2]).toBeGreaterThan(REACH - 0.02);
      expect(s.at[i * 2]).toBeLessThan(1 - REACH + 0.02);
      expect(s.at[i * 2 + 1] - REACH).toBeGreaterThan(0.38);
    }
  });

  it("looks at both halves of a two-coloured cover", () => {
    const g = cover((u) => (u < 0.5 ? [220, 60, 40] : [30, 80, 200]));
    const xs = [...pickSpots(g, lettering(() => 0)).at].filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeLessThan(0.5);
    expect(Math.max(...xs)).toBeGreaterThan(0.5);
  });

  it("lifts a dark cover and holds a bright one back", () => {
    const none = lettering(() => 0);
    expect(pickSpots(cover(() => [20, 20, 30]), none).gain).toBeGreaterThan(1.5);
    expect(pickSpots(cover(() => [240, 240, 235]), none).gain).toBeLessThan(0.8);
  });
});
