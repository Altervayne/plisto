// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { YARNS, readCartoon } from "./cartoon";
import { makeGrid } from "../shared/coverPlay";

// -- Type Imports --
import type { Lettering } from "../shared/coverPlay";

const S = 64;

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** An S x S cover from a colour per pixel, top row first. */
function cover(at: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const [r, g, b] = at(x, y);
      d.set([r, g, b, 255], (y * S + x) * 4);
    }
  }
  return d;
}

/** A lettering field with the given zone and ink everywhere. */
function field(zone: number, ink: number): Lettering {
  return { size: 256, zone: new Float32Array(256 * 256).fill(zone), ink: new Float32Array(256 * 256).fill(ink), any: zone, inkRgb: null, groundRgb: null };
}

function read(rgba: Uint8ClampedArray, ends: number, picks: number, lt = field(0, 0)) {
  return readCartoon(makeGrid(rgba, S, ends, picks), lt, makeGrid(rgba, S, 256, 256));
}

describe("woven cartoon", () => {
  const r = lcg(7);
  const noisy = cover(() => [r() * 255, r() * 255, r() * 255]);

  it("cuts a full basket and gives every warp end one of its yarns", () => {
    const cl = read(noisy, 46, 35);
    expect(cl.yarn).toHaveLength(YARNS);
    expect(cl.pick).toHaveLength(46 * 35);
    expect(Math.max(...cl.pick)).toBeLessThan(YARNS);
    expect(cl.split.every((v) => v === -1)).toBe(true);
  });

  it("counts picks from the bottom of the tile", () => {
    const cl = read(cover((_x, y) => (y < S / 2 ? [230, 30, 30] : [30, 30, 230])), 20, 16);
    const bottom = cl.yarn[cl.pick[0]];
    const top = cl.yarn[cl.pick[15 * 20]];
    expect(bottom[2]).toBeGreaterThan(bottom[0]);
    expect(top[0]).toBeGreaterThan(top[2]);
  });

  it("weaves lettering in two half passes, the letter yarn where the ink is", () => {
    const flat = cover(() => [240, 240, 240]);
    const cl = read(flat, 20, 16, field(1, 1));
    expect(cl.split.every((v) => v >= 0 && v < YARNS)).toBe(true);
  });

  it("is the same reading for the same cover", () => {
    const a = read(noisy, 46, 35);
    const b = read(noisy, 46, 35);
    expect(Array.from(a.pick)).toEqual(Array.from(b.pick));
    expect(a.yarn).toEqual(b.yarn);
  });
});
