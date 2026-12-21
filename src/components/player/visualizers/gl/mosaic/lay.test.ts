// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { ROWS, backOf, layRows, layTile } from "./lay";
import { makeGrid } from "../shared/coverPlay";
import { rng } from "../shared/paint";

// -- Type Imports --
import type { LayInput } from "./lay";
import type { Lettering } from "../shared/coverPlay";
import type { MockRgb } from "../shared/mockStage";

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const PALETTE: MockRgb[] = [[200, 40, 40], [30, 90, 200], [240, 220, 120]];

/** A 64 px cover: a dark left half and a light right half, so it has one strong edge down the middle. */
function cover(): Uint8ClampedArray {
  const n = 64;
  const px = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p = (j * n + i) * 4;
      const v = i < n / 2 ? 40 : 220;
      px[p] = v;
      px[p + 1] = v;
      px[p + 2] = v;
      px[p + 3] = 255;
    }
  }
  return px;
}

/** A lettering field with one zone over the top-left quarter, or none. */
function text(zoned: boolean): Lettering {
  const S = 256;
  const zone = new Float32Array(S * S);
  const ink = new Float32Array(S * S);
  if (zoned) {
    for (let j = 0; j < S / 4; j++) {
      for (let i = 0; i < S / 4; i++) {
        zone[j * S + i] = 1;
        ink[j * S + i] = (i >> 2) & 1;
      }
    }
  }
  return { size: S, zone, ink, any: zoned ? 1 : 0, inkRgb: null, groundRgb: null };
}

function input(zoned: boolean): LayInput {
  const px = cover();
  return { g64: makeGrid(px, 64, 64, 64), g128: makeGrid(px, 64, 128, 128), g256: makeGrid(px, 64, 256, 256), text: text(zoned) };
}

describe("backOf", () => {
  it("keeps the front's tone, lifted only by a small floor", () => {
    const r = lcg(7);
    for (let k = 0; k < 200; k++) {
      const front = [r() * 255, r() * 255, r() * 255];
      const back = backOf(front, PALETTE);
      expect(luma(back)).toBeLessThanOrEqual(luma(front) + 8.01);
      for (const v of back) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(255);
      }
    }
  });

  it("takes the hue of the nearest cover colour", () => {
    const back = backOf([190, 60, 50], PALETTE);
    expect(back[0]).toBeGreaterThan(back[1]);
    expect(back[0]).toBeGreaterThan(back[2]);
  });
});

describe("layTile", () => {
  it("is the same tile for the same cover and seed", () => {
    const a = layTile(input(false), PALETTE, 38, rng(4127));
    const b = layTile(input(false), PALETTE, 38, rng(4127));
    expect(a).toEqual(b);
  });

  it("covers the whole tile and cuts smaller stones along the edge", () => {
    const list = layTile(input(false), PALETTE, 38, rng(4127));
    expect(list.length).toBeGreaterThan(38 * 38);
    for (const t of list) {
      expect(t.u).toBeGreaterThan(0);
      expect(t.u).toBeLessThan(1);
      expect(t.v).toBeGreaterThan(0);
      expect(t.v).toBeLessThan(1);
    }
    const nearEdge = list.filter((t) => Math.abs(t.u - 0.5) < 0.03);
    const flat = list.filter((t) => t.u < 0.3);
    const mean = (l: typeof list) => l.reduce((s, t) => s + t.hw, 0) / l.length;
    expect(mean(nearEdge)).toBeLessThan(mean(flat) * 0.7);
  });

  it("keeps the cover the right way round: the left stones are dark, the right ones light", () => {
    const list = layTile(input(false), PALETTE, 38, rng(4127));
    for (const t of list) {
      if (t.u < 0.4) expect(luma(t.front)).toBeLessThan(80);
      if (t.u > 0.6) expect(luma(t.front)).toBeGreaterThan(180);
    }
  });

  it("sets lettering as small square courses, only on a tile wide enough", () => {
    const wide = layTile(input(true), PALETTE, 38, rng(4127));
    const inZone = wide.filter((t) => t.u < 0.2 && t.v < 0.2);
    expect(inZone.length).toBeGreaterThan(0);
    for (const t of inZone) {
      expect(t.hw).toBeCloseTo(t.hh, 6);
      expect(Math.abs(t.ang)).toBeLessThanOrEqual(0.03);
    }
    const small = layTile(input(true), PALETTE, 18, rng(4127));
    expect(small).toEqual(layTile(input(false), PALETTE, 18, rng(4127)));
  });
});

describe("layRows", () => {
  it("lays every row outside the tile, each further out than the last", () => {
    const hm = { r: [100, 100, 200, 200] as [number, number, number, number], x: 100, y: 100, w: 200, h: 200, cx: 200, cy: 200, rad: 12 };
    const rows = layRows(hm, 38, input(false).g64, rng(911));
    expect(rows.length).toBe(ROWS);
    let last = 0;
    for (const row of rows) {
      expect(row.length).toBeGreaterThan(0);
      const out = row.reduce((s, t) => s + Math.max(Math.abs(t.x - hm.cx), Math.abs(t.y - hm.cy)), 0) / row.length;
      expect(out).toBeGreaterThan(Math.max(last, hm.w / 2));
      last = out;
    }
  });
});
