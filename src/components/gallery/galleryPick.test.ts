// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  coverPool,
  GALLERY_COLUMNS,
  GALLERY_ROWS,
  isRealSource,
  REAL_COVERS_FLOOR,
  shuffled,
  wallColumns,
  type PoolCover,
} from "./galleryPick";

const cover = (albumId: number, real = true): PoolCover => ({ albumId, src: `c${albumId}`, real });
const covers = (n: number, real = true) => Array.from({ length: n }, (_, i) => cover(i + 1, real));

/** A small deterministic generator, so shuffles repeat. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("isRealSource", () => {
  it("counts embedded, adjacent and imported art as the user's own", () => {
    expect(["embedded", "adjacent", "imported"].every(isRealSource)).toBe(true);
    expect(isRealSource("library")).toBe(false);
    expect(isRealSource("automatic")).toBe(false);
  });
});

describe("coverPool", () => {
  it("uses real covers alone at the floor", () => {
    const found = [...covers(REAL_COVERS_FLOOR), cover(100, false)];
    expect(coverPool(found)).toHaveLength(REAL_COVERS_FLOOR);
    expect(coverPool(found).every((c) => c.real)).toBe(true);
  });

  it("adds Plisto-made covers below the floor", () => {
    const found = [...covers(REAL_COVERS_FLOOR - 1), cover(100, false)];
    expect(coverPool(found)).toHaveLength(REAL_COVERS_FLOOR);
  });

  it("is empty when nothing resolved", () => {
    expect(coverPool([])).toEqual([]);
  });
});

describe("shuffled", () => {
  it("keeps every item and leaves the input alone", () => {
    const input = [1, 2, 3, 4, 5];
    const out = shuffled(input, seeded(7));
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("wallColumns", () => {
  it("gives no wall for an empty pool", () => {
    expect(wallColumns([], Math.random)).toEqual([]);
  });

  it("fills the wall with no repeat inside a column when the pool is large enough", () => {
    const wall = wallColumns(covers(60), seeded(3));
    expect(wall).toHaveLength(GALLERY_COLUMNS);
    for (const column of wall) {
      expect(column).toHaveLength(GALLERY_ROWS);
      expect(new Set(column.map((c) => c.albumId)).size).toBe(GALLERY_ROWS);
    }
  });

  it("keeps column neighbours apart in a pool that covers the whole wall", () => {
    const wall = wallColumns(covers(GALLERY_COLUMNS * GALLERY_ROWS), seeded(5));
    const ids = wall.flat().map((c) => c.albumId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("repeats covers when the pool is small", () => {
    const wall = wallColumns(covers(3), seeded(1));
    expect(wall.flat().every((c) => c.albumId >= 1 && c.albumId <= 3)).toBe(true);
    expect(wall[0]).toHaveLength(GALLERY_ROWS);
  });

  it("is repeatable under the same random source", () => {
    expect(wallColumns(covers(30), seeded(9))).toEqual(wallColumns(covers(30), seeded(9)));
  });
});
