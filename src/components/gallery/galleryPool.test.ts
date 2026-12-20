// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { gatherCovers, type PoolSource } from "./galleryPool";

// -- Type Imports --
import type { AlbumCoverEntry, CoverSource } from "../../types";

const entryFor = (id: number, source: CoverSource | null): AlbumCoverEntry => ({
  album_id: id,
  cover: source ? { path: `p${id}`, width: 1, height: 1, source } : null,
});

function sourceOf(albumIds: number[], sources: (id: number) => CoverSource | null, calls: number[][] = []): PoolSource {
  return {
    albumIds,
    random: () => 0.5,
    fetchCovers: async (ids) => {
      calls.push(ids);
      return ids.map((id) => entryFor(id, sources(id)));
    },
    srcOf: (path) => `asset:${path}`,
    cancelled: () => false,
  };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("gatherCovers", () => {
  it("stops asking once enough real covers turned up", async () => {
    const calls: number[][] = [];
    const found = await gatherCovers(sourceOf(ids(400), () => "embedded", calls), 30);
    expect(found.length).toBeGreaterThanOrEqual(30);
    expect(calls.length).toBeLessThan(400 / 24);
  });

  it("reads the whole library when real covers are scarce, skipping albums with none", async () => {
    const found = await gatherCovers(sourceOf(ids(50), (id) => (id % 2 ? "automatic" : null)), 56);
    expect(found).toHaveLength(25);
    expect(found.every((c) => !c.real && c.src.startsWith("asset:"))).toBe(true);
  });

  it("marks library and automatic covers as not real", async () => {
    const found = await gatherCovers(sourceOf([1, 2, 3], (id) => (id === 1 ? "imported" : "library")), 56);
    expect(found.filter((c) => c.real)).toHaveLength(1);
  });

  it("skips a chunk that fails", async () => {
    const source = sourceOf(ids(48), () => "embedded");
    let first = true;
    const inner = source.fetchCovers;
    source.fetchCovers = async (chunk) => {
      if (first) {
        first = false;
        throw new Error("boom");
      }
      return inner(chunk);
    };
    expect(await gatherCovers(source, 56)).toHaveLength(24);
  });

  it("returns nothing once cancelled", async () => {
    const source = sourceOf(ids(10), () => "embedded");
    source.cancelled = () => true;
    expect(await gatherCovers(source, 56)).toEqual([]);
  });
});
