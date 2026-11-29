// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { deriveAlbumTwins, useAlbumTwinsStore } from "./store";

// -- Type Imports --
import type { AlbumRow } from "../../types";

const listAlbumTwinDismissals = vi.fn();
vi.mock("../../lib/ipc", () => ({
  listAlbumTwinDismissals: (...a: unknown[]) => listAlbumTwinDismissals(...a),
}));

function album(id: number): AlbumRow {
  return {
    id,
    title: "X",
    album_artist: "A",
    year: null,
    genre: null,
    cover_id: null,
    kind: "album",
    track_count: 3,
    created_at: 1,
    updated_at: 1,
  };
}

const twins = [album(1), album(2)];

beforeEach(() => {
  listAlbumTwinDismissals.mockReset();
  useAlbumTwinsStore.setState({ dismissals: null, failed: false });
});

describe("deriveAlbumTwins", () => {
  it("is loading, with no groups, until the projections have landed", () => {
    expect(deriveAlbumTwins("loading", twins, [], false).status).toBe("loading");
    expect(deriveAlbumTwins("stalled", twins, [], false).status).toBe("stalled");
    expect(deriveAlbumTwins("loading", twins, [], false).groups).toEqual([]);
  });

  it("is loading while the dismissals are not read", () => {
    const view = deriveAlbumTwins("ready", twins, null, false);
    expect(view.status).toBe("loading");
    expect(view.groups).toEqual([]);
  });

  it("is failed, never an empty ready, when the read failed with nothing held", () => {
    const view = deriveAlbumTwins("ready", twins, null, true);
    expect(view.status).toBe("failed");
    expect(view.groups).toEqual([]);
  });

  it("finds the groups once everything has loaded", () => {
    const view = deriveAlbumTwins("ready", twins, [], false);
    expect(view.status).toBe("ready");
    expect(view.groups.map((g) => g.key)).toEqual(["1,2"]);
  });

  // Zustand re-renders a subscriber only when its selector's result changes under Object.is.
  it("returns the same object while its inputs are unchanged", () => {
    const dismissals = [] as { album_lo: number; album_hi: number }[];
    const first = deriveAlbumTwins("ready", twins, dismissals, false);
    expect(Object.is(deriveAlbumTwins("ready", twins, dismissals, false), first)).toBe(true);
    expect(Object.is(deriveAlbumTwins("loading", twins, null, false), deriveAlbumTwins("loading", twins, null, false))).toBe(true);
  });
});

describe("loadDismissals", () => {
  it("reads as failed on a rejection with none held, never as no dismissals", async () => {
    listAlbumTwinDismissals.mockRejectedValue(new Error("unknown command"));
    await useAlbumTwinsStore.getState().loadDismissals();
    const s = useAlbumTwinsStore.getState();
    expect(s.dismissals).toBeNull();
    expect(s.failed).toBe(true);
  });

  it("recovers once a read lands", async () => {
    listAlbumTwinDismissals.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce([]);
    await useAlbumTwinsStore.getState().loadDismissals();
    await useAlbumTwinsStore.getState().loadDismissals();
    const s = useAlbumTwinsStore.getState();
    expect(s.dismissals).toEqual([]);
    expect(s.failed).toBe(false);
  });

  it("keeps the pairs it holds when a later read fails", async () => {
    useAlbumTwinsStore.setState({ dismissals: [{ album_lo: 1, album_hi: 2 }] });
    listAlbumTwinDismissals.mockRejectedValue(new Error("x"));
    await useAlbumTwinsStore.getState().loadDismissals();
    expect(useAlbumTwinsStore.getState().dismissals).toEqual([{ album_lo: 1, album_hi: 2 }]);
  });
});
