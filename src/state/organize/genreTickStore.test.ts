// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- State Imports --
import { useAppStore } from "../store";
import { useOrganizeStore } from "./store";
import { useGenreTickStore } from "./genreTickStore";
import { leaveTicks } from "./tickLeave";

// -- Unit Imports --
import { setTicks } from "./genreTicks";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  Channel: class {},
  convertFileSrc: (path: string) => path,
}));
vi.mock("../plugins/libraryWatch", async (original) => {
  const real = await original<typeof import("../plugins/libraryWatch")>();
  return { ...real, reportLibraryChange: vi.fn() };
});

const member = (track_id: number, genre_ids: number[]) => ({ album_id: 4, track_id, genre_ids });
const listsOf = () => useOrganizeStore.getState().org.membership.map((r) => r.genre_ids);
const appLists = () => useAppStore.getState().tracks.map((r) => r.genre_ids);
const CHANGE = { track_id: 2, before: [], after: [5] };

const tickSecond = () => {
  const { begin, patch } = useGenreTickStore.getState();
  begin(4, 5);
  patch((d) => setTicks(d, useOrganizeStore.getState().org.membership, [2], true));
};

beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockImplementation(async (cmd: string) => {
    if (cmd === "list_genres") return [{ id: 5, name: "House", track_count: 1 }];
    if (cmd === "save_album_genres") return [CHANGE];
    return undefined;
  });
  useGenreTickStore.getState().discard();
  useAppStore.setState({ tracks: [{ id: 1, genre_ids: [5] }, { id: 2, genre_ids: [] }] as never });
  useOrganizeStore.setState({
    org: { albums: [], membership: [member(1, [5]), member(2, [])] as never },
    orgReady: true,
    past: [],
    future: [],
    error: null,
  });
});

describe("saving", () => {
  it("writes nothing before Save, then one command for the changed track", async () => {
    tickSecond();
    expect(invoke).not.toHaveBeenCalled();
    await useGenreTickStore.getState().save();

    expect(invoke).toHaveBeenCalledWith("save_album_genres", {
      albumId: 4,
      tracks: [{ track_id: 2, genre_ids: [5] }],
      newGenres: [],
    });
    expect(listsOf()).toEqual([[5], [5]]);
    expect(appLists()).toEqual([[5], [5]]);
    expect(useGenreTickStore.getState().draft).toBeNull();
    expect(useOrganizeStore.getState().past).toHaveLength(1);
  });

  it("keeps the draft when the save is refused", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "save_album_genres") throw "the proposal is out of date";
      if (cmd === "list_genres") return [{ id: 5, name: "House", track_count: 1 }];
      throw new Error("offline");
    });
    tickSecond();
    await useGenreTickStore.getState().save();

    expect(useGenreTickStore.getState().failed).toBe("stale");
    expect(useGenreTickStore.getState().draft).not.toBeNull();
    expect(useOrganizeStore.getState().past).toEqual([]);
  });

  it("undoes and redoes the save from its receipt", async () => {
    tickSecond();
    await useGenreTickStore.getState().save();

    await useOrganizeStore.getState().undo();
    expect(invoke).toHaveBeenCalledWith("replay_album_genres", { changes: [CHANGE], redo: false });
    expect(listsOf()).toEqual([[5], []]);
    expect(appLists()).toEqual([[5], []]);

    useOrganizeStore.getState().redo();
    await vi.waitFor(() => expect(listsOf()).toEqual([[5], [5]]));
    expect(invoke).toHaveBeenCalledWith("replay_album_genres", { changes: [CHANGE], redo: true });
  });

  it("drops the history rather than write over a newer list", async () => {
    tickSecond();
    await useGenreTickStore.getState().save();
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "replay_album_genres") throw "the proposal is out of date";
      throw new Error("offline");
    });

    expect(await useOrganizeStore.getState().undo()).toBe(false);
    const { past, future, error } = useOrganizeStore.getState();
    expect([past, future]).toEqual([[], []]);
    expect(error).not.toBeNull();
  });
});

describe("leaving", () => {
  it("goes at once when nothing differs", () => {
    useGenreTickStore.getState().begin(4, 5);
    const go = vi.fn();
    leaveTicks(go);
    expect(go).toHaveBeenCalled();
    expect(useGenreTickStore.getState().draft).toBeNull();
  });

  it("asks with changes, then stays, discards or saves", async () => {
    tickSecond();
    const go = vi.fn();
    leaveTicks(go);
    expect(go).not.toHaveBeenCalled();
    expect(useGenreTickStore.getState().asking).toBe(true);

    useGenreTickStore.getState().stay();
    expect(useGenreTickStore.getState().draft).not.toBeNull();

    leaveTicks(go);
    useGenreTickStore.getState().discard();
    expect(go).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();

    tickSecond();
    leaveTicks(go);
    await useGenreTickStore.getState().save();
    expect(go).toHaveBeenCalledTimes(2);
  });
});
