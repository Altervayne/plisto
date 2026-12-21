// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { drawRelief, stepStand } from "./relief";

// -- Type Imports --
import type { Cast } from "./cast";
import type { ReliefLook } from "./relief";

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function cast(n: number, seed: number): Cast {
  const r = lcg(seed);
  const rgb = new Uint8ClampedArray(n * n * 4);
  const hgt = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    rgb[i * 4] = Math.floor(r() * 256);
    rgb[i * 4 + 1] = Math.floor(r() * 256);
    rgb[i * 4 + 2] = Math.floor(r() * 256);
    rgb[i * 4 + 3] = 255;
    hgt[i] = r();
  }
  return { n, rgb, hgt };
}

const look = (up: number, kLit = 0, rad = 0): ReliefLook => ({ up, kLit, foot: 26, step: 0, line: [255, 255, 255], lineA: 0, rad });

const alpha = (out: Uint8ClampedArray, n: number, x: number, p: number) => out[(p * n + x) * 4 + 3];

describe("drawRelief", () => {
  it("at rest is the cover pixel for pixel, with clear room above", () => {
    const n = 24;
    const up = 5;
    const cs = cast(n, 7);
    const out = new Uint8ClampedArray(n * (n + up) * 4);
    drawRelief(cs, new Float32Array(n), look(up), out, new Int32Array(n));
    for (let p = 0; p < up * n * 4; p++) expect(out[p]).toBe(0);
    for (let i = 0; i < n * n * 4; i++) expect(out[up * n * 4 + i]).toBe(cs.rgb[i]);
  });

  it("a lifted row rises into the room above and leaves nothing unpainted below it", () => {
    const n = 16;
    const up = 6;
    const cs = cast(n, 11);
    cs.hgt.fill(1);
    const amp = new Float32Array(n).fill(4);
    const out = new Uint8ClampedArray(n * (n + up) * 4);
    drawRelief(cs, amp, look(up, 1), out, new Int32Array(n));
    // The top row stands 4 pixels up, and every pixel from there down is painted.
    for (let x = 0; x < n; x++) {
      expect(out[((up - 5) * n + x) * 4 + 3]).toBe(0);
      for (let p = up - 4; p < n + up; p++) expect(out[(p * n + x) * 4 + 3]).toBe(255);
    }
  });

  it("at rest cuts all four tile corners to the radius and keeps the rest of the edge", () => {
    const n = 32;
    const up = 6;
    const rad = 8;
    const cs = cast(n, 3);
    const out = new Uint8ClampedArray(n * (n + up) * 4);
    // A rest lift of a pixel or two, as the scene draws when quiet.
    drawRelief(cs, new Float32Array(n).fill(1.5), look(up, 0, rad), out, new Int32Array(n));
    for (const x of [0, 1, n - 2, n - 1]) {
      for (const y of [0, 1, n - 2, n - 1]) expect(alpha(out, n, x, up + y)).toBe(0);
      // Nothing of a small rise stands above a corner either.
      for (let p = 0; p < up; p++) expect(alpha(out, n, x, p)).toBe(0);
    }
    // Inside the radius the art is whole: the middle of each edge and a point past the curve.
    expect(alpha(out, n, n >> 1, up)).toBe(255);
    expect(alpha(out, n, 0, up + (n >> 1))).toBe(255);
    expect(alpha(out, n, rad, up + rad)).toBe(255);
    expect(alpha(out, n, n - 1 - rad, up + n - 1 - rad)).toBe(255);
  });

  it("rounds a lifted top corner at the height the land stands", () => {
    const n = 32;
    const up = 20;
    const cs = cast(n, 5);
    cs.hgt.fill(1);
    const out = new Uint8ClampedArray(n * (n + up) * 4);
    drawRelief(cs, new Float32Array(n).fill(16), look(up, 0, 8), out, new Int32Array(n));
    // The whole top row stands 16 pixels up: its corners are cut there, and the tile edge below them is face.
    expect(alpha(out, n, 0, up - 16)).toBe(0);
    expect(alpha(out, n, n - 1, up - 16)).toBe(0);
    expect(alpha(out, n, n >> 1, up - 16)).toBe(255);
    expect(alpha(out, n, 0, up)).toBe(255);
    expect(alpha(out, n, n - 1, up)).toBe(255);
    expect(alpha(out, n, 0, up + n - 1)).toBe(0);
  });

  it("a still and a long pause lie flat, with no pixel above the tile, and playing eases the stand in", () => {
    const n = 24;
    const up = 8;
    const cs = cast(n, 9);
    cs.hgt.fill(1);
    let paused = 1;
    for (let i = 0; i < 600; i++) paused = stepStand(paused, false, false, 1 / 60);
    for (const stand of [stepStand(1, true, true, 1 / 60), paused]) {
      // The scene lifts every row by its height times the stand.
      const out = new Uint8ClampedArray(n * (n + up) * 4);
      drawRelief(cs, new Float32Array(n).fill(4 * stand), look(up, 0, 6), out, new Int32Array(n));
      for (let p = 0; p < up * n; p++) expect(out[p * 4 + 3]).toBe(0);
    }
    const one = stepStand(0, true, false, 1 / 60);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(0.1);
  });
});
