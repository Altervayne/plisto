// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  AlbumMergeRefusedError,
  applyCommand,
  commandToIpc,
  invertCommand,
  replayAlbumMerge,
} from "./orgCommands";
import { planAssign } from "./assignPlan";
import type { AlbumMerge, Command, OrgState, SetCover } from "./orgCommands";
import { libraryNext, slotsOf } from "../covers/coverBinding";

// -- IPC Imports --
import * as ipc from "../../lib/ipc";

// -- State Imports --
import { retargetSpotlightPrefs, revertSpotlightPrefs } from "../home/spotlightPrefs";

// -- Type Imports --
import type { AlbumMergeReceipt, AlbumRow, AlbumTrackRow } from "../../types";

// The write sink the engine calls, stubbed so a test can see which writes a command makes.
vi.mock("../../lib/ipc", () => ({
  addTracksToAlbum: vi.fn(async () => {}),
  mergeAlbums: vi.fn(),
  undoMergeAlbums: vi.fn(async () => {}),
  reapplyAlbumsFromTags: vi.fn(async () => {}),
  removeTracksFromAlbum: vi.fn(async () => {}),
  revertAlbumsFromTags: vi.fn(async () => {}),
  setAlbumFields: vi.fn(async () => {}),
  setAlbumLayout: vi.fn(async () => {}),
  setCoverBinding: vi.fn(async () => {}),
  setMemberPlacement: vi.fn(async () => {}),
  setTrackOverrides: vi.fn(async () => {}),
}));

// The Home layout writes a merge makes for its Spotlights, stubbed so a test can see when each runs.
vi.mock("../home/spotlightPrefs", () => ({
  retargetSpotlightPrefs: vi.fn(() => [{ key: "home_layout_player", changes: [] }]),
  revertSpotlightPrefs: vi.fn(),
}));

const fields = {
  title: "X",
  album_artist: null,
  year: null,
  genre: null,
  cover_id: null,
  visualizer: null,
  updated_at: 1,
};

function receipt(keeperId: number): AlbumMergeReceipt {
  return {
    keeper_id: keeperId,
    keeper_before: fields,
    keeper_after: fields,
    removed_albums: [],
    moved_members: [],
    moved_entries: [],
    removed_dismissals: [],
    moved_pin_items: [],
    keeper_note_before: null,
    keeper_note_after: null,
    removed_notes: [],
  };
}

function albumMerge(over: Partial<AlbumMerge> = {}): AlbumMerge {
  return {
    kind: "albumMerge",
    requests: [{ keeper_id: 1, twin_ids: [2] }],
    receipts: [receipt(1)],
    merged: [],
    spotlights: [],
    applied: true,
    ...over,
  };
}

// A membership row with the track-level fields a fixture does not care about defaulted.
function row(albumId: number, trackId: number, trackNo: number, over: Partial<AlbumTrackRow> = {}): AlbumTrackRow {
  return {
    album_id: albumId,
    track_id: trackId,
    source_path: `/m/${trackId}.mp3`,
    filename: `${trackId}.mp3`,
    duration_secs: 100,
    track_no: trackNo,
    disc_no: 1,
    raw_title: `raw ${trackId}`,
    raw_artist: "raw artist",
    title_override: null,
    artist_override: null,
    has_embedded_cover: null,
    missing_at: null,
    keep_own_cover: false,
    genre_ids: [],
    ...over,
  };
}

function album(id: number, trackCount: number, over: Partial<AlbumRow> = {}): AlbumRow {
  return {
    id,
    title: `Album ${id}`,
    album_artist: null,
    year: null,
    genre: null,
    cover_id: null,
    kind: "album",
    track_count: trackCount,
    created_at: 1,
    updated_at: 1,
    ...over,
  };
}

// Album A (id 1) holds tracks 10, 11; album B (id 2) holds track 20.
function fixture(): OrgState {
  return {
    albums: [album(1, 2), album(2, 1)],
    membership: [row(1, 10, 1), row(1, 11, 2), row(2, 20, 1)],
  };
}

// The assign command the store builds for moving one track into an album.
function moveCommand(state: OrgState, albumId: number, trackId: number): Command {
  return planAssign(state.membership, [], albumId, [trackId])!;
}

describe("applyCommand", () => {
  it("replaces an album's fields", () => {
    const next = { title: "Renamed", album_artist: "AA", year: 1999, genre: "Jazz" };
    const state = applyCommand(fixture(), { kind: "setAlbumFields", albumId: 1, next, prev: { title: "Album 1", album_artist: null, year: null, genre: null } });
    const a = state.albums.find((x) => x.id === 1)!;
    expect([a.title, a.album_artist, a.year, a.genre]).toEqual(["Renamed", "AA", 1999, "Jazz"]);
  });

  it("replaces one membership row's overrides and numbering", () => {
    const next = { title_override: "Clean", artist_override: null, track_no: 5, disc_no: 2 };
    const state = applyCommand(fixture(), {
      kind: "setTrackOverrides",
      albumId: 1,
      trackId: 11,
      next,
      prev: { title_override: null, artist_override: null, track_no: 2, disc_no: 1 },
    });
    const r = state.membership.find((x) => x.track_id === 11)!;
    expect([r.title_override, r.track_no, r.disc_no]).toEqual(["Clean", 5, 2]);
  });

  it("moves a track into another album and leaves it there only", () => {
    const state = applyCommand(fixture(), moveCommand(fixture(), 2, 11));
    expect(state.membership.filter((r) => r.track_id === 11).map((r) => r.album_id)).toEqual([2]);
    // Track 11 appends after B's existing track 20.
    expect(state.membership.find((r) => r.track_id === 11)!.track_no).toBe(2);
    expect(state.albums.find((a) => a.id === 1)!.track_count).toBe(1);
    expect(state.albums.find((a) => a.id === 2)!.track_count).toBe(2);
  });

  it("drops an unassigned track back to loose", () => {
    const cmd: Command = {
      kind: "unassign",
      albumId: 1,
      trackIds: [10],
      before: [{ assigned: true, row: row(1, 10, 1) }],
      after: [{ assigned: false, trackId: 10 }],
    };
    const state = applyCommand(fixture(), cmd);
    expect(state.membership.some((r) => r.track_id === 10)).toBe(false);
    expect(state.albums.find((a) => a.id === 1)!.track_count).toBe(1);
  });
});

// Swaps album A's two tracks on disc 1.
const swapLayout: Command = {
  kind: "setAlbumLayout",
  albumId: 1,
  next: [
    { track_id: 11, disc_no: 1, track_no: 1 },
    { track_id: 10, disc_no: 1, track_no: 2 },
  ],
  prev: [
    { track_id: 10, disc_no: 1, track_no: 1 },
    { track_id: 11, disc_no: 1, track_no: 2 },
  ],
};

describe("invertCommand", () => {
  const cases: Record<string, Command> = {
    setAlbumFields: {
      kind: "setAlbumFields",
      albumId: 1,
      next: { title: "Renamed", album_artist: "AA", year: 1999, genre: "Jazz" },
      prev: { title: "Album 1", album_artist: null, year: null, genre: null },
    },
    setTrackOverrides: {
      kind: "setTrackOverrides",
      albumId: 1,
      trackId: 11,
      next: { title_override: "Clean", artist_override: "X", track_no: 5, disc_no: 2 },
      prev: { title_override: null, artist_override: null, track_no: 2, disc_no: 1 },
    },
    setAlbumLayout: swapLayout,
    assign: moveCommand(fixture(), 2, 11),
    unassign: {
      kind: "unassign",
      albumId: 1,
      trackIds: [10],
      before: [{ assigned: true, row: row(1, 10, 1) }],
      after: [{ assigned: false, trackId: 10 }],
    },
  };

  for (const [name, cmd] of Object.entries(cases)) {
    it(`do then undo is identity for ${name}`, () => {
      const start = fixture();
      const undone = applyCommand(applyCommand(start, cmd), invertCommand(cmd));
      expect(undone).toEqual(start);
    });

    it(`double-invert round-trips for ${name}`, () => {
      expect(invertCommand(invertCommand(cmd))).toEqual(cmd);
    });
  }

  it("flips an album merge's side and round-trips, leaving the projection alone", () => {
    const cmd = albumMerge();
    const inverse = invertCommand(cmd) as AlbumMerge;
    expect(inverse.applied).toBe(false);
    expect(inverse.receipts).toBe(cmd.receipts);
    expect(invertCommand(inverse)).toEqual(cmd);
    const start = fixture();
    expect(applyCommand(start, cmd)).toBe(start);
  });

  it("restores a moved track to its origin with the same row values", () => {
    const start = fixture();
    const cmd = moveCommand(start, 2, 11);
    const moved = applyCommand(start, cmd);
    const restored = applyCommand(moved, invertCommand(cmd));
    expect(restored.membership.find((r) => r.track_id === 11)).toEqual(row(1, 11, 2));
  });
});

describe("command sequences", () => {
  it("walks the state back through N undos and forward through redo", () => {
    const start = fixture();

    // Build each command against the state it actually applies to, the way the store captures prev.
    const before: OrgState[] = [];
    const sequence: Command[] = [];
    let state = start;

    const step = (cmd: Command): void => {
      before.push(state);
      sequence.push(cmd);
      state = applyCommand(state, cmd);
    };

    step(swapLayout);
    step({
      kind: "setAlbumFields",
      albumId: 2,
      next: { title: "B", album_artist: "BB", year: 2000, genre: null },
      prev: { title: "Album 2", album_artist: null, year: null, genre: null },
    });
    step(moveCommand(state, 2, 10));

    // Undo in reverse: each step returns to the state before that command.
    for (let i = sequence.length - 1; i >= 0; i--) {
      state = applyCommand(state, invertCommand(sequence[i]));
      expect(state).toEqual(before[i]);
    }
    expect(state).toEqual(start);

    // Redo the first command re-applies it.
    const redone = applyCommand(state, sequence[0]);
    expect(redone).toEqual(before[1]);
  });
});

describe("commandToIpc", () => {
  beforeEach(() => vi.clearAllMocks());

  it("writes membership only for a move and for its undo, never the track's edits", async () => {
    const start = fixture();
    start.membership = start.membership.map((r) =>
      r.track_id === 11 ? { ...r, title_override: "Edited", artist_override: "Someone" } : r,
    );
    const cmd = moveCommand(start, 2, 11);

    await commandToIpc(cmd);
    expect(ipc.addTracksToAlbum).toHaveBeenCalledWith(2, [11]);
    expect(ipc.setMemberPlacement).toHaveBeenCalledWith(2, 11, 2, false);

    await commandToIpc(invertCommand(cmd));
    expect(ipc.addTracksToAlbum).toHaveBeenLastCalledWith(1, [11]);
    expect(ipc.setMemberPlacement).toHaveBeenLastCalledWith(1, 11, 2, false);

    expect(ipc.setTrackOverrides).not.toHaveBeenCalled();
  });

  it("undoes an album merge from its receipts", async () => {
    const cmd = albumMerge({ applied: false });
    await commandToIpc(cmd);
    expect(ipc.undoMergeAlbums).toHaveBeenCalledWith(cmd.receipts);
    expect(ipc.mergeAlbums).not.toHaveBeenCalled();
  });

  it("redoes an album merge over the same requests and swaps in the new receipts", async () => {
    const fresh = [receipt(1)];
    vi.mocked(ipc.mergeAlbums).mockResolvedValue({ receipts: fresh, refused: [] });
    const cmd = albumMerge();
    const next = await replayAlbumMerge(cmd);
    expect(ipc.mergeAlbums).toHaveBeenCalledWith(cmd.requests);
    expect(next.receipts).toBe(fresh);
    expect(next.requests).toBe(cmd.requests);
  });

  it("puts the Spotlights back after the undo is written", async () => {
    const spotlights = [{ key: "home_layout_both", changes: [] }];
    const cmd = albumMerge({ applied: false, spotlights });
    await replayAlbumMerge(cmd);
    expect(revertSpotlightPrefs).toHaveBeenCalledWith(spotlights);
    expect(vi.mocked(revertSpotlightPrefs).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(ipc.undoMergeAlbums).mock.invocationCallOrder[0],
    );
  });

  it("follows the keepers again on redo, only for the twins this run removed", async () => {
    const landed = { ...receipt(1), removed_albums: [{ id: 2, created_at: 20 }] } as unknown as AlbumMergeReceipt;
    vi.mocked(ipc.mergeAlbums).mockResolvedValue({ receipts: [landed], refused: [] });
    const merged = [
      { twinId: 2, twinStamp: 20, keeperId: 1, keeperStamp: 10 },
      { twinId: 3, twinStamp: 30, keeperId: 1, keeperStamp: 10 },
    ];
    const next = await replayAlbumMerge(albumMerge({ merged }));
    expect(retargetSpotlightPrefs).toHaveBeenLastCalledWith([merged[0]]);
    expect(next.spotlights).toEqual([{ key: "home_layout_player", changes: [] }]);
  });

  it("throws when a redo merge is refused, after what passed is written", async () => {
    const refusal = { keeper_id: 1, reason: "keeper_gone", album_id: 1, album_title: "X" } as const;
    vi.mocked(ipc.mergeAlbums).mockResolvedValue({ receipts: [], refused: [refusal] });
    await expect(replayAlbumMerge(albumMerge())).rejects.toBeInstanceOf(AlbumMergeRefusedError);
  });

  it("writes membership only for an unassign, and its undo restores the keep-own-cover flag", async () => {
    const cmd: Command = {
      kind: "unassign",
      albumId: 1,
      trackIds: [10],
      before: [{ assigned: true, row: row(1, 10, 1, { title_override: "Edited", keep_own_cover: true }) }],
      after: [{ assigned: false, trackId: 10 }],
    };

    await commandToIpc(cmd);
    expect(ipc.removeTracksFromAlbum).toHaveBeenCalledWith(1, [10]);

    await commandToIpc(invertCommand(cmd));
    expect(ipc.addTracksToAlbum).toHaveBeenCalledWith(1, [10]);
    expect(ipc.setMemberPlacement).toHaveBeenCalledWith(1, 10, 1, true);

    expect(ipc.setTrackOverrides).not.toHaveBeenCalled();
  });
});

describe("setCover", () => {
  beforeEach(() => vi.clearAllMocks());

  // Three tracks bound three ways: a Plisto cover over a kept image, an image of the user's own, nothing.
  const target = { kind: "tracks" as const, ids: [7, 8, 9] };
  const prev = slotsOf(target, [
    { coverId: 50, keptArtId: 40, library: true },
    { coverId: 41, keptArtId: null, library: false },
    { coverId: null, keptArtId: null, library: false },
  ]);
  const cmd: SetCover = { kind: "setCover", next: libraryNext(prev, 60), prev };

  it("double-invert round-trips and leaves the projection alone", () => {
    expect(invertCommand(invertCommand(cmd))).toEqual(cmd);
    const start = fixture();
    expect(applyCommand(start, cmd)).toBe(start);
  });

  it("undo restores each track of a set exactly, in one step", async () => {
    await commandToIpc(invertCommand(cmd));
    expect(vi.mocked(ipc.setCoverBinding).mock.calls).toEqual([
      [{ kind: "tracks", ids: [7] }, 50, 40],
      [{ kind: "tracks", ids: [8] }, 41, null],
      [{ kind: "tracks", ids: [9] }, null, null],
    ]);
  });

  it("redo binds the Plisto cover over each track, keeping each track's own image", async () => {
    await commandToIpc(cmd);
    expect(vi.mocked(ipc.setCoverBinding).mock.calls).toEqual([
      [{ kind: "tracks", ids: [7] }, 60, 40],
      [{ kind: "tracks", ids: [8] }, 60, 41],
      [{ kind: "tracks", ids: [9] }, 60, null],
    ]);
  });
});
