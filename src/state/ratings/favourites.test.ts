// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  favouriteTracks,
  playableFavouriteIds,
  saveFavouritesAsPlaylist,
  shuffleStartIndex,
} from "./favourites";

// -- Type Imports --
import type { TrackRow } from "../../types";

const track = (id: number, over: Partial<TrackRow> = {}) =>
  ({ id, missing_at: null, favourite: false, favourite_at: null, ...over }) as TrackRow;
const heart = (id: number, at: number, over: Partial<TrackRow> = {}) =>
  track(id, { favourite: true, favourite_at: at, ...over });

describe("favouriteTracks", () => {
  it("keeps only hearted tracks, newest heart first", () => {
    const rows = [heart(1, 10), track(2), heart(3, 30), heart(4, 20)];
    expect(favouriteTracks(rows).map((t) => t.id)).toEqual([3, 4, 1]);
  });

  it("leaves the input untouched and keeps a gone favourite listed", () => {
    const rows = [heart(1, 10, { missing_at: 5 }), heart(2, 20)];
    expect(favouriteTracks(rows).map((t) => t.id)).toEqual([2, 1]);
    expect(rows.map((t) => t.id)).toEqual([1, 2]);
  });
});

describe("playableFavouriteIds", () => {
  it("skips gone favourites and keeps list order", () => {
    const list = [heart(3, 30), heart(4, 20, { missing_at: 9 }), heart(1, 10)];
    expect(playableFavouriteIds(list)).toEqual([3, 1]);
  });
});

describe("saveFavouritesAsPlaylist", () => {
  const now = new Date(2026, 10, 29);

  it("creates one playlist holding the present tracks in list order", async () => {
    const create = vi.fn(async () => 7);
    const addTracks = vi.fn(async () => {});
    const remove = vi.fn(async () => {});
    const list = [heart(3, 30), heart(4, 20, { missing_at: 9 }), heart(1, 10)];
    const id = await saveFavouritesAsPlaylist(list, "Favourites", now, create, addTracks, remove);
    expect(id).toBe(7);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith("Favourites 2026-11-29");
    expect(addTracks).toHaveBeenCalledWith(7, [3, 1]);
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes the empty playlist and rethrows when filling it fails", async () => {
    const create = vi.fn(async () => 7);
    const addTracks = vi.fn(async () => {
      throw new Error("write failed");
    });
    const remove = vi.fn(async () => {});
    await expect(
      saveFavouritesAsPlaylist([heart(1, 10)], "Favourites", now, create, addTracks, remove),
    ).rejects.toThrow("write failed");
    expect(remove).toHaveBeenCalledWith(7);
  });

  it("creates nothing when no favourite is playable", async () => {
    const create = vi.fn(async () => 7);
    const addTracks = vi.fn(async () => {});
    const list = [heart(4, 20, { missing_at: 9 })];
    const remove = vi.fn(async () => {});
    expect(await saveFavouritesAsPlaylist(list, "Favourites", now, create, addTracks, remove)).toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(addTracks).not.toHaveBeenCalled();
  });
});

describe("shuffleStartIndex", () => {
  it("follows the injected random source, so the start is not pinned to the newest", () => {
    expect(shuffleStartIndex(5, () => 0)).toBe(0);
    expect(shuffleStartIndex(5, () => 0.5)).toBe(2);
    expect(shuffleStartIndex(5, () => 0.99)).toBe(4);
  });

  it("stays in range when the source returns 1", () => {
    expect(shuffleStartIndex(3, () => 1)).toBe(2);
  });
});
