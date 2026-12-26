// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { buildGenreRecords } from "./genreRecords";

// -- Type Imports --
import type { AlbumKind, AlbumRow, TrackRow } from "../../types";

const album = (id: number, kind: AlbumKind = "album"): AlbumRow => ({
  id,
  title: `Album ${id}`,
  album_artist: null,
  year: null,
  genre: null,
  cover_id: null,
  kind,
  track_count: 1,
  created_at: 1,
  updated_at: 1,
});
const track = (id: number, ...genre_ids: number[]) => ({ id, genre_ids }) as TrackRow;
const on = (album_id: number, ...tracks: number[]) => tracks.map((track_id) => ({ album_id, track_id }));

describe("buildGenreRecords", () => {
  it("lists a genre's albums with the most of its tracks first", () => {
    const records = buildGenreRecords(
      [track(1, 7), track(2, 7, 8), track(3, 7), track(4, 8)],
      [...on(1, 1), ...on(2, 2, 3, 4)],
      [album(1), album(2)],
    );
    expect(records.get(7)?.albums.map((a) => [a.album.id, a.tracks])).toEqual([[2, 2], [1, 1]]);
    expect(records.get(8)?.albums.map((a) => [a.album.id, a.tracks])).toEqual([[2, 2]]);
    expect(records.get(7)?.loose).toEqual([]);
  });

  it("orders equal albums by id, whatever the track order", () => {
    const records = buildGenreRecords([track(2, 7), track(1, 7)], [...on(9, 2), ...on(3, 1)], [album(9), album(3)]);
    expect(records.get(7)?.albums.map((a) => a.album.id)).toEqual([3, 9]);
  });

  it("keeps singles apart from albums and from tracks on neither", () => {
    const records = buildGenreRecords([track(5, 7), track(6, 7)], on(4, 6), [album(4, "single")]);
    expect(records.get(7)?.albums).toEqual([]);
    expect(records.get(7)?.singles.map((a) => a.album.id)).toEqual([4]);
    expect(records.get(7)?.loose.map((t) => t.id)).toEqual([5]);
  });

  it("has no entry for a genre on no track", () => {
    expect(buildGenreRecords([track(1)], [], []).size).toBe(0);
  });
});
