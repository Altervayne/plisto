// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { buildPinLookup } from "./pinItems";
import { buildPinIndex, candidateKey, searchPinIndex } from "./pinSearch";

// -- Type Imports --
import type { AlbumRow, AlbumTrackRow, TrackRow } from "../../../types";

const track = (id: number, title: string, over: Partial<TrackRow> = {}) =>
  ({
    id,
    filename: `${id}.mp3`,
    raw_title: title,
    raw_artist: "Marlow",
    title_edit: null,
    artist_edit: null,
    missing_at: null,
    genre_ids: [],
    added_at: id,
    ...over,
  }) as TrackRow;

const album = (id: number, title: string, kind: "album" | "single", created_at: number): AlbumRow => ({
  id,
  title,
  album_artist: "Marlow",
  year: 2019,
  genre: null,
  cover_id: null,
  kind,
  track_count: 1,
  created_at,
  updated_at: 0,
});

const index = buildPinIndex(
  buildPinLookup(
    [track(1, "Salt Meridian"), track(2, "Moth Light"), track(3, "Gone Song", { missing_at: 1 }), track(4, "Glow")],
    [album(10, "Salt Meridian", "album", 1), album(11, "Static Bloom", "album", 5), album(20, "Glow", "single", 2)],
    [
      { album_id: 10, track_id: 1, track_no: 1, disc_no: 1 },
      { album_id: 20, track_id: 4, track_no: 1, disc_no: 1 },
    ] as AlbumTrackRow[],
  ),
  "Untitled",
);

describe("pin search", () => {
  it("offers the newest of each kind for an empty query, gone tracks left out", () => {
    const out = searchPinIndex(index, "", "all");
    expect(out.album.map((c) => c.title)).toEqual(["Static Bloom", "Salt Meridian"]);
    expect(out.track.map((c) => c.targetId)).toEqual([4, 2, 1]);
  });

  it("matches folded tokens across title and artist, a title match first", () => {
    const out = searchPinIndex(index, "marlow salt", "all");
    expect(out.album.map((c) => c.targetId)).toEqual([10]);
    expect(out.track.map((c) => c.targetId)).toEqual([1]);
  });

  it("narrows to one scope", () => {
    const out = searchPinIndex(index, "glow", "single");
    expect(out.single).toHaveLength(1);
    expect(out.album).toEqual([]);
    expect(out.track).toEqual([]);
  });

  it("adds a single through its member track and an album as itself", () => {
    const [single] = searchPinIndex(index, "glow", "single").single;
    expect(single).toMatchObject({ targetId: 4, coverId: 20 });
    expect(candidateKey(single)).toBe("track:4");
    expect(candidateKey(searchPinIndex(index, "static", "album").album[0])).toBe("album:11");
  });

  it("finds nothing for a word that matches nothing", () => {
    const out = searchPinIndex(index, "velvet", "all");
    expect([out.album, out.single, out.track].every((l) => l.length === 0)).toBe(true);
  });
});
