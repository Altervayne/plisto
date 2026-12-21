// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { boxBlur, controlRects, coverSource, grid, home, letterAt, letters, makeGrid } from "./coverPlay";

// -- Type Imports --
import type { MockGeo } from "./mockStage";

type Pixel = (x: number, y: number) => [number, number, number];

const paintRgba = (n: number, at: Pixel) => {
  const d = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [r, g, b] = at(x, y);
      d.set([r, g, b, 255], (y * n + x) * 4);
    }
  }
  return d;
};

const sourceOf = (at: Pixel, key: object = {}) => coverSource(key, {}, [], (n) => paintRgba(n, at));

describe("grid", () => {
  // Red across the top quarter, blue below, and a white column down the left edge only.
  const at: Pixel = (x, y) => (x < 64 ? [255, 255, 255] : y < 128 ? [255, 0, 0] : [0, 0, 255]);

  it("reads rows from the top", () => {
    const g = grid(sourceOf(at), 8, 8);
    expect(g.rgb[(0 * 8 + 4) * 3]).toBe(255);
    expect(g.rgb[(0 * 8 + 4) * 3 + 2]).toBe(0);
    expect(g.rgb[(7 * 8 + 4) * 3]).toBe(0);
    expect(g.rgb[(7 * 8 + 4) * 3 + 2]).toBe(255);
  });

  it("reads columns from the left", () => {
    const g = grid(sourceOf(at), 8, 8);
    expect(g.lum[3 * 8 + 0]).toBeCloseTo(1, 5);
    expect(g.lum[3 * 8 + 7]).toBeLessThan(0.5);
  });

  it("keeps a non-square grid in cols x rows order", () => {
    const g = grid(sourceOf(at), 16, 4);
    expect(g.rgb.length).toBe(16 * 4 * 3);
    expect(g.rgb[(0 * 16 + 10) * 3]).toBe(255);
    expect(g.rgb[(3 * 16 + 10) * 3 + 2]).toBe(255);
  });

  it("stretches the luma to the cover's own range", () => {
    const g = grid(sourceOf(() => [40, 40, 40]), 4, 4);
    expect(Math.max(...g.norm)).toBeLessThanOrEqual(1);
    const flat = makeGrid(paintRgba(8, (x) => (x < 4 ? [30, 30, 30] : [60, 60, 60])), 8, 2, 2);
    expect(flat.norm[0]).toBe(0);
    expect(flat.norm[1]).toBeCloseTo(1, 5);
  });

  it("reads the cover once and caches each size", () => {
    let reads = 0;
    const key = {};
    const src = coverSource(key, {}, [], (n) => (reads++, paintRgba(n, at)));
    expect(grid(src, 8, 8)).toBe(grid(src, 8, 8));
    grid(src, 16, 16);
    expect(reads).toBe(1);
  });

  it("re-reads a coverless track when its stand-in colours change", () => {
    const none = {};
    const read = (n: number) => paintRgba(n, () => [9, 9, 9]);
    const a = grid(coverSource(null, none, [[1, 2, 3]], read), 4, 4);
    expect(grid(coverSource(null, none, [[1, 2, 3]], read), 4, 4)).toBe(a);
    expect(grid(coverSource(null, none, [[4, 5, 6]], read), 4, 4)).not.toBe(a);
  });
});

describe("boxBlur", () => {
  it("matches a brute-force clamped box mean", () => {
    const size = 13;
    const src = new Float32Array(size * size).map((_, k) => ((k * 37) % 11) / 10);
    for (const r of [0, 1, 3, 20]) {
      const out = boxBlur(src, size, r);
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          let s = 0;
          let n = 0;
          for (let y = Math.max(0, j - r); y <= Math.min(size - 1, j + r); y++) {
            for (let x = Math.max(0, i - r); x <= Math.min(size - 1, i + r); x++) {
              s += src[y * size + x];
              n++;
            }
          }
          expect(out[j * size + i]).toBeCloseTo(s / n, 5);
        }
      }
    }
  });
});

describe("letters", () => {
  // A mid-grey cover with a patch of small checks (letter-like: dense flips both ways) and, apart from it, one
  // large bright block whose edges flip once per line.
  const patch = { x0: 300, x1: 420, y0: 380, y1: 440 };
  const at: Pixel = (x, y) => {
    if (x >= patch.x0 && x < patch.x1 && y >= patch.y0 && y < patch.y1) return ((x >> 2) + (y >> 2)) & 1 ? [235, 235, 235] : [25, 25, 25];
    if (x >= 60 && x < 200 && y >= 60 && y < 200) return [235, 235, 235];
    return [120, 120, 120];
  };
  const field = letters(sourceOf(at));
  const zoneAt = (px: number, py: number) => field.zone[Math.floor(py / 2) * field.size + Math.floor(px / 2)];

  it("finds the striped patch", () => {
    expect(zoneAt(360, 410)).toBeGreaterThan(0.6);
    expect(field.any).toBeGreaterThan(0.6);
    expect(field.inkRgb).not.toBeNull();
  });

  it("ignores a lone edge and a flat surround", () => {
    expect(zoneAt(60, 130)).toBeLessThan(0.2);
    expect(zoneAt(200, 130)).toBeLessThan(0.2);
    expect(zoneAt(40, 480)).toBe(0);
  });

  it("is cached with the cover", () => {
    const src = sourceOf(at);
    expect(letters(src)).toBe(letters(src));
  });

  it("reports no lettering on a flat cover", () => {
    const flat = letters(sourceOf(() => [90, 90, 90]));
    expect(flat.any).toBe(0);
    expect(flat.inkRgb).toBeNull();
  });
});

describe("letterAt", () => {
  const f = new Float32Array(256 * 256);
  f[10 * 256 + 20] = 1;

  it("reads a cell centre and blends toward its neighbour", () => {
    expect(letterAt(f, 20.5 / 256, 10.5 / 256)).toBeCloseTo(1, 5);
    expect(letterAt(f, 21 / 256, 10.5 / 256)).toBeCloseTo(0.5, 5);
  });

  it("clamps outside the unit square", () => {
    expect(letterAt(f, -1, -1)).toBe(0);
    expect(letterAt(f, 2, 2)).toBe(0);
  });
});

describe("home and controlRects", () => {
  const geo = { tile: [10, 20, 100, 60], tileRadius: 0, radius: 14, controls: [{ role: "seek", rect: [1, 2, 3, 4] }] } as unknown as MockGeo;

  it("centres on the tile and falls back to the cover radius", () => {
    const h = home(geo);
    expect([h.cx, h.cy, h.w, h.h]).toEqual([60, 50, 100, 60]);
    expect(h.rad).toBe(14);
  });

  it("lists the control rects", () => {
    expect(controlRects(geo)).toEqual([[1, 2, 3, 4]]);
  });
});
