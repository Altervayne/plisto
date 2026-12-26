// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { applyGenreChange, previewGenreChange, useGenresStore } from "./store";

// -- Type Imports --
import type { GenreChange } from "../../types";

const h = vi.hoisted(() => ({
  ready: true,
  log: [] as string[],
  preview: vi.fn(),
  apply: vi.fn(),
  report: vi.fn(),
}));
vi.mock("../../lib/ipc", () => ({ previewGenreChange: h.preview, applyGenreChange: h.apply }));
vi.mock("../organize/store", () => ({
  useOrganizeStore: {
    getState: () => ({ orgReady: h.ready, loadOrganization: async () => void h.log.push("organization") }),
  },
}));
vi.mock("../store", () => ({
  useAppStore: { getState: () => ({ loadTracks: async () => void h.log.push("tracks") }) },
}));
vi.mock("../plugins/libraryWatch", () => ({ reportLibraryChange: h.report }));

const merge: GenreChange = { kind: "merge", groups: [{ target_id: 1, source_ids: [2] }] };
const remove: GenreChange = { kind: "remove", genre_ids: [2] };
const outcome = { tracks: 2, genres: 1, point_saved: false, track_ids: [7, 8], landed_ids: [1] };

beforeEach(() => {
  vi.clearAllMocks();
  h.ready = true;
  h.log = [];
  h.apply.mockResolvedValue(outcome);
  h.report.mockImplementation(() => h.log.push("report"));
  useGenresStore.setState({ openId: null });
});

describe("a genre change", () => {
  it("reloads the organization and the tracks, then reports one change", async () => {
    expect(await applyGenreChange(merge)).toEqual({ ok: true, value: outcome });
    expect(h.log).toEqual(["organization", "tracks", "report"]);
    expect(h.report).toHaveBeenCalledWith({ track_ids: [7, 8], albums: false, playlists: false });
  });

  it("reports nothing when no track carried the genre", async () => {
    h.apply.mockResolvedValue({ ...outcome, track_ids: [], landed_ids: [] });
    await applyGenreChange(remove);
    expect(h.log).toEqual(["organization", "tracks"]);
  });

  it("opens the kept genre, or the given one after a removal", async () => {
    useGenresStore.setState({ openId: 2 });
    await applyGenreChange(merge);
    expect(useGenresStore.getState().openId).toBe(1);

    useGenresStore.setState({ openId: 2 });
    h.apply.mockResolvedValue({ ...outcome, landed_ids: [] });
    await applyGenreChange(remove, 5);
    expect(useGenresStore.getState().openId).toBe(5);
  });

  it("leaves another open genre alone", async () => {
    useGenresStore.setState({ openId: 9 });
    await applyGenreChange(merge);
    expect(useGenresStore.getState().openId).toBe(9);
  });

  it("reloads on a stale refusal and reports nothing", async () => {
    h.apply.mockRejectedValue("stale");
    expect(await applyGenreChange(merge)).toEqual({ ok: false, reason: "stale" });
    expect(h.log).toEqual(["organization", "tracks"]);
  });

  it.each([
    ["noPoint", "noPoint"],
    ["overlap", "failed"],
    ["disk I/O error", "failed"],
  ])("reads %s as %s and reloads nothing", async (rejection, reason) => {
    h.apply.mockRejectedValue(rejection);
    expect(await applyGenreChange(merge)).toEqual({ ok: false, reason });
    expect(h.log).toEqual([]);
  });

  it("waits for the albums to have loaded", async () => {
    h.ready = false;
    expect(await applyGenreChange(merge)).toEqual({ ok: false, reason: "failed" });
    expect(await previewGenreChange(merge)).toEqual({ ok: false, reason: "failed" });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.preview).not.toHaveBeenCalled();
  });
});
