// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { heartMany, heartOne, rateMany, rateOne } from "./actions";
import { packRating, unpackRating } from "./useTrackRating";
import { useAppStore } from "../store";
import { orgLoader, useOrganizeStore } from "../organize/store";
import { playlistsLoader } from "../playlists/store";
import { reportLibraryChange } from "../plugins/libraryWatch";

// -- IPC Imports --
import * as ipc from "../../lib/ipc";

// -- Type Imports --
import type { RatingPrior, RatingRow, TrackRow } from "../../types";

vi.mock("../../lib/ipc", async (original) => {
  const real = await original<typeof import("../../lib/ipc")>();
  return {
    ...real,
    setTrackStars: vi.fn(),
    setTrackFavourite: vi.fn(),
    restoreTrackRatings: vi.fn(),
    listTracks: vi.fn(),
    loadOrganization: vi.fn(),
    loadPlaylists: vi.fn(),
  };
});
vi.mock("../plugins/libraryWatch", async (original) => {
  const real = await original<typeof import("../plugins/libraryWatch")>();
  return { ...real, reportLibraryChange: vi.fn() };
});

const mocked = vi.mocked(ipc);

const track = (id: number, over: Partial<TrackRow> = {}) =>
  ({ id, missing_at: null, genre_ids: [], ...over }) as TrackRow;
const rrow = (id: number, over: Partial<RatingRow> = {}): RatingRow => ({
  track_id: id,
  stars: null,
  favourite: false,
  favourite_at: null,
  updated_at: 1,
  ...over,
});
const starPrior = (id: number, before: RatingRow | null, stars: number): RatingPrior => ({
  track_id: id,
  field: "stars",
  prior: before,
  after: rrow(id, { stars }),
});
const heartPrior = (id: number, before: RatingRow | null, on: boolean): RatingPrior => ({
  track_id: id,
  field: "favourite",
  prior: before,
  after: rrow(id, { favourite: on, favourite_at: on ? 5 : null }),
});

const tracksNow = () => useAppStore.getState().tracks;
const byId = (id: number) => tracksNow().find((t) => t.id === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  orgLoader.reset();
  playlistsLoader.reset();
  useAppStore.setState({ tracks: [track(1), track(2, { stars: 4 }), track(3, { missing_at: 9 })] });
  useOrganizeStore.setState({ past: [], future: [], orgReady: true });
  mocked.listTracks.mockResolvedValue({ rows: [track(1), track(2), track(3)], total: 3 });
});

describe("patchTrackRatings", () => {
  it("is idempotent: an equal row changes nothing and keeps the array", () => {
    const before = tracksNow();
    expect(useAppStore.getState().patchTrackRatings([rrow(2, { stars: 4 })])).toEqual([]);
    expect(tracksNow()).toBe(before);
    expect(useAppStore.getState().patchTrackRatings([rrow(2, { stars: 5 })])).toEqual([2]);
    expect(useAppStore.getState().patchTrackRatings([rrow(2, { stars: 5 })])).toEqual([]);
  });

  it("clears a track to unrated and not hearted for an empty row", () => {
    useAppStore.getState().patchTrackRatings([rrow(2)]);
    expect(byId(2)).toMatchObject({ stars: null, favourite: false, favourite_at: null });
  });
});

describe("single-track writes", () => {
  it("patches the row, writes, reports and lands no undo entry", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 3)]);
    await rateOne(1, 3);
    expect(byId(1).stars).toBe(3);
    expect(mocked.setTrackStars).toHaveBeenCalledWith([1], 3);
    expect(reportLibraryChange).toHaveBeenCalledWith({ track_ids: [1], albums: false, playlists: false });
    expect(useOrganizeStore.getState().past).toHaveLength(0);
  });

  it("hearts with a stamp and un-hearts without", async () => {
    mocked.setTrackFavourite.mockResolvedValue([]);
    await heartOne(1, true);
    expect(byId(1).favourite).toBe(true);
    expect(byId(1).favourite_at).not.toBeNull();
    await heartOne(1, false);
    expect(byId(1)).toMatchObject({ favourite: false, favourite_at: null });
  });

  it("reloads the tracks when the write fails", async () => {
    mocked.setTrackStars.mockRejectedValue(new Error("nope"));
    await rateOne(1, 5);
    expect(mocked.listTracks).toHaveBeenCalled();
    expect(byId(1).stars ?? null).toBeNull();
  });

  it("skips a gone track without writing", async () => {
    await rateOne(3, 5);
    expect(mocked.setTrackStars).not.toHaveBeenCalled();
    expect(byId(3).stars ?? null).toBeNull();
  });

  it("sends a one-track many-write through the single path", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 2)]);
    await rateMany([1], 2);
    expect(useOrganizeStore.getState().past).toHaveLength(0);
  });
});

describe("heart stamps and gone tracks", () => {
  it("keeps the first stamp when a hearted track is hearted again in a batch", async () => {
    useAppStore.setState({ tracks: [track(1, { favourite: true, favourite_at: 2 }), track(2)] });
    mocked.setTrackFavourite.mockResolvedValue([heartPrior(2, null, true)]);
    await heartMany([1, 2], true);
    expect(mocked.setTrackFavourite).toHaveBeenCalledWith([2], true);
    expect(byId(1).favourite_at).toBe(2);
    expect(byId(2).favourite_at).not.toBeNull();
  });

  it("sends one present and one gone track through the single path", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 2)]);
    await rateMany([1, 3], 2);
    expect(mocked.setTrackStars).toHaveBeenCalledWith([1], 2);
    expect(useOrganizeStore.getState().past).toHaveLength(0);
  });

  it("redo leaves a track that went missing untouched", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 5), starPrior(2, rrow(2, { stars: 4 }), 5)]);
    mocked.restoreTrackRatings.mockResolvedValue([]);
    await rateMany([1, 2], 5);
    useOrganizeStore.getState().undo();
    useAppStore.setState({ tracks: tracksNow().map((t) => (t.id === 1 ? { ...t, missing_at: 9 } : t)) });
    useOrganizeStore.getState().redo();
    expect(byId(1).stars ?? null).toBeNull();
    expect(byId(2).stars).toBe(5);
  });
});

describe("multi-track writes and undo", () => {
  it("lands one undo entry and undo writes the exact priors back", async () => {
    const priors = [starPrior(1, null, 5), starPrior(2, rrow(2, { stars: 4 }), 5)];
    mocked.setTrackStars.mockResolvedValue(priors);
    mocked.restoreTrackRatings.mockResolvedValue([]);
    await rateMany([1, 2, 3], 5);
    expect(mocked.setTrackStars).toHaveBeenCalledWith([1, 2], 5);
    expect(useOrganizeStore.getState().past).toHaveLength(1);
    expect([byId(1).stars, byId(2).stars]).toEqual([5, 5]);

    useOrganizeStore.getState().undo();
    expect(mocked.restoreTrackRatings).toHaveBeenCalledWith(priors);
    expect(byId(1).stars).toBeNull();
    expect(byId(2).stars).toBe(4);
  });

  it("undo of a first heart restores a deleted row and redo hearts again", async () => {
    const priors = [heartPrior(1, null, true), heartPrior(2, null, true)];
    mocked.setTrackFavourite.mockResolvedValue(priors);
    mocked.restoreTrackRatings.mockResolvedValue([]);
    await heartMany([1, 2], true);
    expect(byId(1).favourite).toBe(true);

    useOrganizeStore.getState().undo();
    expect(byId(1)).toMatchObject({ favourite: false, favourite_at: null });
    expect(mocked.restoreTrackRatings).toHaveBeenCalledWith(priors);

    useOrganizeStore.getState().redo();
    expect(mocked.setTrackFavourite).toHaveBeenLastCalledWith([1, 2], true);
    expect(byId(2).favourite).toBe(true);
  });

  it("undo of a heart leaves the track's stars alone", async () => {
    useAppStore.setState({ tracks: [track(1, { stars: 3 }), track(2)] });
    mocked.setTrackFavourite.mockResolvedValue([
      heartPrior(1, rrow(1, { stars: 3 }), true),
      heartPrior(2, null, true),
    ]);
    mocked.restoreTrackRatings.mockResolvedValue([]);
    await heartMany([1, 2], true);
    useOrganizeStore.getState().undo();
    expect(byId(1)).toMatchObject({ stars: 3, favourite: false });
  });

  it("records nothing when no prior changed", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(2, rrow(2, { stars: 4 }), 4)]);
    await rateMany([1, 2], 4);
    expect(useOrganizeStore.getState().past).toHaveLength(0);
  });
});

describe("selector packing", () => {
  it("packs and unpacks rating primitives", () => {
    expect(unpackRating(packRating(4, true, false))).toEqual({ stars: 4, fromFile: true, favourite: false });
    expect(unpackRating(packRating(0, false, true))).toEqual({ stars: 0, fromFile: false, favourite: true });
    expect(unpackRating(-1)).toEqual({ stars: 0, fromFile: false, favourite: false });
  });
});
