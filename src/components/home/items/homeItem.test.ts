// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { albumItem, extraLine, featureLine, rowLine, singleItem, trackItem } from "./homeItem";
import { createT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../../types";

const t = createT("en");

const track = (id: number, over: Partial<TrackRow> = {}) =>
  ({
    id,
    filename: `${id}.mp3`,
    raw_title: `Track ${id}`,
    raw_artist: "Artist",
    raw_album: "Tagged",
    raw_year: 2001,
    title_edit: null,
    artist_edit: null,
    album_edit: null,
    year_edit: null,
    duration_secs: 200,
    missing_at: null,
    genre_ids: [],
    ...over,
  }) as TrackRow;

const album = (over: Partial<AlbumRow> = {}): AlbumRow => ({
  id: 7,
  title: "Salt Meridian",
  album_artist: "Marlow",
  year: 2019,
  genre: null,
  cover_id: null,
  kind: "album",
  track_count: 2,
  created_at: 0,
  updated_at: 0,
  ...over,
});

describe("home items", () => {
  it("reads a track's filed album over its tag", () => {
    const item = trackItem(track(1), new Map([[1, album()]]));
    expect(item).toMatchObject({ kind: "track", album: "Salt Meridian", trackIds: [1], gone: false });
    expect(featureLine(item, t)).toBe("Salt Meridian");
    expect(extraLine(item, t)).toBe("From Salt Meridian");
    expect(rowLine(item, t)).toBe("Artist");
  });

  it("reads an album as gone only when every member is", () => {
    const members = [track(1, { missing_at: 5 }), track(2)];
    expect(albumItem(album(), members, "Untitled").gone).toBe(false);
    const gone = albumItem(album(), members.map((m) => ({ ...m, missing_at: 5 })), "Untitled");
    expect(gone.gone).toBe(true);
    expect(gone.trackIds).toEqual([1, 2]);
    expect(gone.durationSecs).toBe(400);
  });

  it("names an album's kind, count and year", () => {
    const item = albumItem(album(), [track(1), track(2)], "Untitled");
    expect(featureLine(item, t)).toBe("Album \u00b7 2 tracks \u00b7 2019");
    expect(rowLine(item, t)).toBe("Album \u00b7 Marlow");
    expect(extraLine(item, t)).toBe("2 tracks \u00b7 2019");
  });

  it("plays a single's one track under the single's id", () => {
    const item = singleItem(album({ id: 9, kind: "single", title: "Coast" }), track(4));
    expect(item).toMatchObject({ kind: "single", id: 9, trackIds: [4] });
    expect(featureLine(item, t)).toBe("Single \u00b7 2019");
  });
});
