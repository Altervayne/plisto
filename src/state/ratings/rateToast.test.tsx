// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { announceHearted, announceRated, dismissRateToast, undoRated, useRateToast } from "./rateToast";
import { heartMany, rateMany } from "./actions";
import { useAppStore } from "../store";
import { orgLoader, useOrganizeStore } from "../organize/store";
import { playlistsLoader } from "../playlists/store";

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
const row = (id: number, over: Partial<RatingRow> = {}): RatingRow => ({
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
  after: row(id, { stars }),
});
const byId = (id: number) => useAppStore.getState().tracks.find((t) => t.id === id)!;

// The pill's state, read through the same subscription the toast uses.
function Probe() {
  const { notice, visible } = useRateToast();
  return <i data-visible={visible} data-kind={notice.kind} data-count={notice.count} />;
}
const pill = () => renderToStaticMarkup(<Probe />);

beforeEach(() => {
  vi.useFakeTimers();
  // A node run has no window: lend the emitter the fake timers and the loaders a no-op listener API.
  vi.stubGlobal("window", {
    setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id: number) => globalThis.clearTimeout(id),
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.clearAllMocks();
  orgLoader.reset();
  playlistsLoader.reset();
  useAppStore.setState({ tracks: [track(1), track(2, { stars: 4 }), track(3), track(4, { missing_at: 9 })] });
  useOrganizeStore.setState({ past: [], future: [], orgReady: true });
  mocked.listTracks.mockResolvedValue({ rows: [track(1), track(2), track(3)], total: 3 });
  mocked.restoreTrackRatings.mockResolvedValue([]);
});

afterEach(() => {
  dismissRateToast();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the rate toast emitter", () => {
  it("shows a rate with its count and hides after its window", () => {
    announceRated(3, 4);
    expect(pill()).toContain('data-visible="true"');
    expect(pill()).toContain('data-kind="rated"');
    expect(pill()).toContain('data-count="3"');
    vi.advanceTimersByTime(5000);
    expect(pill()).toContain('data-visible="false"');
  });

  it("reads zero stars as a cleared rating", () => {
    announceRated(2, 0);
    expect(pill()).toContain('data-kind="cleared"');
  });

  it("names a heart and an un-heart", () => {
    announceHearted(2, true);
    expect(pill()).toContain('data-kind="favourited"');
    announceHearted(2, false);
    expect(pill()).toContain('data-kind="unfavourited"');
  });

  it("ignores a non-positive count", () => {
    announceRated(0, 3);
    announceHearted(0, true);
    expect(pill()).toContain('data-visible="false"');
  });
});

describe("the pill's identity", () => {
  it("Undo after a later Ctrl+Z does nothing to the first rating, and the pill is gone", async () => {
    mocked.setTrackStars.mockResolvedValueOnce([starPrior(1, null, 5), starPrior(2, row(2, { stars: 4 }), 5)]);
    announceRated(await rateMany([1, 2], 5), 5);
    mocked.setTrackStars.mockResolvedValueOnce([starPrior(1, row(1, { stars: 5 }), 3), starPrior(3, null, 3)]);
    announceRated(await rateMany([1, 3], 3), 3);
    expect(pill()).toContain('data-visible="true"');

    useOrganizeStore.getState().undo();
    expect(pill()).toContain('data-visible="false"');

    mocked.restoreTrackRatings.mockClear();
    undoRated();
    expect(mocked.restoreTrackRatings).not.toHaveBeenCalled();
    expect(useOrganizeStore.getState().past).toHaveLength(1);
  });

  it("is retired by a redo too", async () => {
    mocked.setTrackStars.mockResolvedValueOnce([starPrior(1, null, 5), starPrior(2, row(2, { stars: 4 }), 5)]);
    announceRated(await rateMany([1, 2], 5), 5);
    useOrganizeStore.getState().undo();
    useOrganizeStore.getState().redo();
    expect(pill()).toContain('data-visible="false"');
  });
});

describe("clearing a rating nobody can see", () => {
  it("writes nothing and records nothing for tracks without a rating", async () => {
    expect(await rateMany([1, 3], 0)).toBe(0);
    expect(mocked.setTrackStars).not.toHaveBeenCalled();
    expect(useOrganizeStore.getState().past).toHaveLength(0);
  });

  it("still clears a file rating, which is visible", async () => {
    useAppStore.setState({ tracks: [track(1, { raw_rating: 3 }), track(3, { raw_rating: 2 })] });
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 0), starPrior(3, null, 0)]);
    expect(await rateMany([1, 3], 0)).toBe(2);
    expect(mocked.setTrackStars).toHaveBeenCalledWith([1, 3], 0);
  });

  it("sends only the rated tracks of a mixed clear", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(2, row(2, { stars: 4 }), 0)]);
    await rateMany([1, 2, 3], 0);
    expect(mocked.setTrackStars).toHaveBeenCalledWith([2], 0);
  });
});

describe("the bar's undo path", () => {
  it("counts the tracks a bar rate wrote, skipping a gone one", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 5), starPrior(2, row(2, { stars: 4 }), 5), starPrior(3, null, 5)]);
    const written = await rateMany([1, 2, 3, 4], 5);
    expect(mocked.setTrackStars).toHaveBeenCalledWith([1, 2, 3], 5);
    expect(written).toBe(3);
  });

  it("counts nothing for a single track, which has no undo entry", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 5)]);
    expect(await rateMany([1], 5)).toBe(0);
    expect(await heartMany([4], true)).toBe(0);
  });

  it("Undo on the pill puts the priors back", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 5), starPrior(2, row(2, { stars: 4 }), 5)]);
    announceRated(await rateMany([1, 2], 5), 5);
    expect(byId(1).stars).toBe(5);
    undoRated();
    expect(useOrganizeStore.getState().past).toHaveLength(0);
    expect(byId(1).stars).toBeNull();
    expect(byId(2).stars).toBe(4);
  });

  it("Undo on the pill leaves a later undo step alone", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 5), starPrior(2, row(2, { stars: 4 }), 5)]);
    announceRated(await rateMany([1, 2], 5), 5);
    const other = { kind: "unassign", albumId: 1, trackIds: [], before: [], after: [] } as never;
    useOrganizeStore.setState((s) => ({ past: [...s.past, other] }));
    undoRated();
    expect(useOrganizeStore.getState().past).toHaveLength(2);
    expect(byId(1).stars).toBe(5);
  });

  it("Ctrl+Z, the store's own undo, undoes a bar rate", async () => {
    mocked.setTrackStars.mockResolvedValue([starPrior(1, null, 5), starPrior(3, null, 5)]);
    await rateMany([1, 3], 5);
    useOrganizeStore.getState().undo();
    expect(byId(1).stars).toBeNull();
    expect(byId(3).stars).toBeNull();
  });
});
