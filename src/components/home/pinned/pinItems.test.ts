// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  buildPinLookup,
  movedIds,
  capName,
  pinCounts,
  playableTrackIds,
  playlistEntryCounts,
  playlistOverlap,
  presentRows,
  removalPlan,
  resolvePinItems,
  rowKey,
  toggleState,
} from "./pinItems";

// -- Type Imports --
import type { AlbumRow, AlbumTrackRow, PinItemRow, PinRow, PlaylistAlbumEntryRow, PlaylistTrackRow, TrackRow } from "../../../types";

const track = (id: number, over: Partial<TrackRow> = {}) =>
  ({
    id,
    filename: `${id}.mp3`,
    raw_title: `Track ${id}`,
    raw_artist: "Artist",
    title_edit: null,
    artist_edit: null,
    year_edit: null,
    raw_year: 2001,
    duration_secs: 100,
    missing_at: null,
    genre_ids: [],
    ...over,
  }) as TrackRow;

const album = (id: number, kind: "album" | "single" = "album"): AlbumRow => ({
  id,
  title: `Album ${id}`,
  album_artist: "Artist",
  year: 2010,
  genre: null,
  cover_id: null,
  kind,
  track_count: 2,
  created_at: 0,
  updated_at: 0,
});

const member = (album_id: number, track_id: number, track_no: number) =>
  ({ album_id, track_id, track_no, disc_no: 1 }) as AlbumTrackRow;

const row = (id: number, over: Partial<PinItemRow>): PinItemRow => ({
  id,
  pin_id: 1,
  track_id: null,
  album_id: null,
  position: id,
  ...over,
});

const lookup = buildPinLookup(
  [track(1), track(2), track(3, { missing_at: 5 }), track(4)],
  [album(10), album(20, "single")],
  [member(10, 2, 2), member(10, 1, 1), member(20, 4, 1)],
);

describe("resolvePinItems", () => {
  const rows = [row(7, { track_id: 3 }), row(8, { album_id: 10 }), row(9, { track_id: 4 }), row(10, { track_id: 99 })];
  const entries = resolvePinItems(rows, lookup, "Untitled");

  it("keeps the stored order and keys each item by its row", () => {
    expect(entries.map((e) => e.item.key)).toEqual(["p7", "p8", "p9"]);
  });

  it("leaves out an item whose row is not loaded", () => {
    expect(entries.some((e) => e.row.id === 10)).toBe(false);
  });

  it("reads a gone track as gone and keeps its place", () => {
    expect(entries[0].item).toMatchObject({ kind: "track", gone: true });
  });

  it("gives an album its members in play order", () => {
    expect(entries[1].item).toMatchObject({ kind: "album", trackIds: [1, 2], gone: false });
  });

  it("draws a track of a single as that single", () => {
    expect(entries[2].item).toMatchObject({ kind: "single", id: 20, trackIds: [4] });
  });

  it("counts every item and the gone ones", () => {
    expect(pinCounts(entries)).toEqual({ total: 3, gone: 1 });
  });
});

describe("row keys and moves", () => {
  it("keys a row by what it stands for, the first of a repeat winning", () => {
    const rows = [row(1, { track_id: 5 }), row(2, { album_id: 5 }), row(3, { track_id: 5 })];
    expect(rowKey(rows[0])).toBe("track:5");
    const present = presentRows(rows);
    expect([...present]).toEqual([["track:5", 1], ["album:5", 2]]);
  });

  it("moves an item onto another's slot and ignores absent ids", () => {
    expect(movedIds([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4]);
    expect(movedIds([1, 2, 3, 4], 4, 2)).toEqual([1, 4, 2, 3]);
    expect(movedIds([1, 2, 3], 1, 9)).toEqual([1, 2, 3]);
  });
});

describe("playlist counts", () => {
  const slots = [
    { id: 1, playlist_id: 5, track_id: 1 },
    { id: 2, playlist_id: 5, track_id: 2 },
    { id: 3, playlist_id: 6, track_id: 1 },
  ] as PlaylistTrackRow[];
  const entries = [{ id: 4, playlist_id: 5, album_id: 10 }] as PlaylistAlbumEntryRow[];

  it("counts tracks, albums and their sum, and an empty playlist as zero", () => {
    expect(playlistEntryCounts(5, slots, entries)).toEqual({ tracks: 2, albums: 1, items: 3 });
    expect(playlistEntryCounts(7, slots, entries).items).toBe(0);
  });

  it("counts what the box already holds", () => {
    const box = [row(1, { track_id: 2 }), row(2, { album_id: 10 }), row(3, { track_id: 99 })];
    expect(playlistOverlap(5, slots, entries, box)).toBe(2);
    expect(playlistOverlap(6, slots, entries, box)).toBe(0);
  });
});

describe("removalPlan", () => {
  const pins = [{ id: 1, label: "Car", mode: "player", created_at: 0, updated_at: 0 }] as PinRow[];
  const items = [row(1, { track_id: 1 }), row(2, { track_id: 2 })];

  it("asks only when the box holds items, naming it and counting them", () => {
    expect(removalPlan(pins, items, true, 1)).toEqual({ kind: "ask", name: "Car", count: 2 });
    expect(removalPlan(pins, [], true, 1)).toEqual({ kind: "now" });
  });

  it("does nothing before the pins load or for a box that is not there", () => {
    expect(removalPlan(pins, items, false, 1)).toEqual({ kind: "skip" });
    expect(removalPlan(pins, items, true, 9)).toEqual({ kind: "skip" });
  });
});

describe("playableTrackIds", () => {
  it("skips a gone member of a partly gone album, and gone items", () => {
    const withGone = buildPinLookup(
      [track(1), track(2, { missing_at: 9 }), track(3)],
      [album(10)],
      [member(10, 1, 1), member(10, 2, 2), member(10, 3, 3)],
    );
    const entries = resolvePinItems([row(1, { album_id: 10 }), row(2, { track_id: 2 })], withGone, "Untitled");
    expect(entries[0].item.trackIds).toEqual([1, 2, 3]);
    expect(playableTrackIds(entries.map((e) => e.item), withGone)).toEqual([1, 3]);
  });
});

describe("toggleState", () => {
  it("reads Add, then Added with the row to remove, from the stored rows", () => {
    const before = [row(1, { track_id: 5 })];
    expect(toggleState(before, "track:6")).toEqual({ done: false, rowId: null });
    const after = [...before, row(2, { track_id: 6 }), row(3, { album_id: 6 })];
    expect(toggleState(after, "track:6")).toEqual({ done: true, rowId: 2 });
    expect(toggleState(after, "album:6")).toEqual({ done: true, rowId: 3 });
  });

  it("follows a reload: the same thing under a new row id, or gone after a remove", () => {
    expect(toggleState([row(9, { track_id: 6 })], "track:6").rowId).toBe(9);
    expect(toggleState([], "track:6").done).toBe(false);
  });
});

describe("capName", () => {
  it("counts characters, not UTF-16 units", () => {
    const name = "a".repeat(39) + "🎵" + "z";
    expect(Array.from(capName(name, 40))).toHaveLength(40);
    expect(capName(name, 40).endsWith("🎵")).toBe(true);
    expect(capName("short", 40)).toBe("short");
  });
});
