// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { albumView, openTarget, playlistView, spotlightClick } from "./spotlightView";
import { expandPlaylist, groupMembers } from "../../playlists/playlistExpand";
import { entryRow, memberRow, slotRow } from "../../playlists/playlistTestRows";
import { createT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow, PlaylistRow, PlaylistTrackRow } from "../../../types";

const t = createT("en");

const PLAYLIST: PlaylistRow = {
  id: 1,
  name: "Late night",
  description: null,
  cover_id: null,
  created_at: 100,
  updated_at: 100,
  track_count: 3,
};

const ALBUM: AlbumRow = {
  id: 5,
  title: "Salt Meridian",
  album_artist: "The Glass Orchard",
  year: 2019,
  genre: null,
  cover_id: null,
  kind: "album",
  track_count: 2,
  created_at: 50,
  updated_at: 50,
};

const slot = (id: number, position: number, trackId: number, title: string): PlaylistTrackRow => ({
  ...slotRow(id, position, trackId),
  title,
  artist: "Night Ferry",
  duration_secs: 240,
});

const members = [
  { ...memberRow(5, 30, 1, 2), raw_title: "Slow Orbit", duration_secs: 200 },
  { ...memberRow(5, 31, 1, 1), raw_title: "Harbour Lights", duration_secs: 300 },
];

/** The playlist drawn from its rows, as the box reads them on every change. */
const drawPlaylist = (row: PlaylistRow, slots: PlaylistTrackRow[]) =>
  playlistView(
    row,
    expandPlaylist(slots, [entryRow(9, 3, 5, false)], groupMembers(members), { orgReady: true }),
    new Map(),
    "Untitled",
    t,
  );

describe("a playlist Spotlight", () => {
  const slots = [slot(1, 1, 10, "First Frost"), slot(2, 2, 11, "Grey Water")];

  it("reads its name, kind, count and length, and its tracks in play order with album members expanded", () => {
    const view = drawPlaylist(PLAYLIST, slots);
    expect(view.name).toBe("Late night");
    expect(view.sub).toBe("Playlist \u00b7 4 tracks \u00b7 16 min");
    expect(view.rows.map((r) => r.title)).toEqual(["First Frost", "Grey Water", "Harbour Lights", "Slow Orbit"]);
    expect(view.ids).toEqual([10, 11, 31, 30]);
    expect(view.source).toEqual({ kind: "playlist", id: 1, label: "Late night" });
  });

  it("follows a rename and a reorder with nothing stored of its own", () => {
    const renamed = { ...PLAYLIST, name: "Late night, winter" };
    const reordered = [slot(2, 1, 11, "Grey Water"), slot(1, 2, 10, "First Frost")];
    const view = drawPlaylist(renamed, reordered);
    expect(view.name).toBe("Late night, winter");
    expect(view.rows.slice(0, 2).map((r) => r.title)).toEqual(["Grey Water", "First Frost"]);
    expect(view.ids.slice(0, 2)).toEqual([11, 10]);
  });

  it("draws a mosaic without a bound cover and the bound cover when it has one", () => {
    expect(drawPlaylist(PLAYLIST, slots).art.kind).toBe("mosaic");
    expect(drawPlaylist({ ...PLAYLIST, cover_id: 4 }, slots).art).toEqual({ kind: "playlist", id: 1 });
  });
});

describe("an album Spotlight", () => {
  it("reads artist, year, count and length, its rows in album order with no artist", () => {
    const view = albumView(ALBUM, members, "Untitled", t);
    expect(view.sub).toBe("The Glass Orchard \u00b7 2019 \u00b7 2 tracks \u00b7 8 min");
    expect(view.rows.map((r) => [r.title, r.artist])).toEqual([
      ["Harbour Lights", null],
      ["Slow Orbit", null],
    ]);
    expect(view.source).toEqual({ kind: "album", id: 5, label: "Salt Meridian" });
  });
});

describe("a click on a Spotlight", () => {
  const view = drawPlaylist(PLAYLIST, [slot(1, 1, 10, "First Frost"), { ...slot(2, 2, 11, "Gone"), missing_at: 1 }]);

  it("plays from the row clicked, or from the top, with the player on", () => {
    expect(spotlightClick(view, true, null)).toEqual({ kind: "play", start: 0 });
    expect(spotlightClick(view, true, 2)).toEqual({ kind: "play", start: 2 });
  });

  it("does nothing on a gone row, with the player on or off", () => {
    expect(spotlightClick(view, true, 1)).toEqual({ kind: "none" });
    expect(spotlightClick(view, false, 1)).toEqual({ kind: "none" });
  });

  it("reveals a track row's own track in All Tracks in Organizer", () => {
    expect(spotlightClick(view, false, 0)).toEqual({ kind: "reveal", trackId: 10 });
    expect(spotlightClick(view, false, 2)).toEqual({ kind: "reveal", trackId: 31 });
  });

  it("opens instead of playing in Organizer: the playlist on its page, the album in its drawer", () => {
    expect(spotlightClick(view, false, null)).toEqual({ kind: "open", target: { playlist: 1 } });
    const album = albumView(ALBUM, members, "Untitled", t);
    expect(spotlightClick(album, false, null)).toEqual({ kind: "open", target: { segment: "albums", drawer: 5 } });
    expect(openTarget("playlist", 7)).toEqual({ playlist: 7 });
  });
});
