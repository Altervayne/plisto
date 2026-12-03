// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { buildSpinPools, mosaicTiles } from "./spinPool";
import { spinCaption } from "./spinCaption";
import { createT } from "../../../i18n";

// -- Type Imports --
import type { SpinLibrary } from "./spinPool";
import type { AlbumRow, AlbumTrackRow, PlaylistRow, PlaylistTrackRow, TrackRow } from "../../../types";

const track = (id: number, over: Partial<TrackRow> = {}) =>
  ({
    id,
    title_edit: null,
    raw_title: `Track ${id}`,
    filename: `${id}.flac`,
    artist_edit: null,
    raw_artist: "Marlow",
    year_edit: null,
    raw_year: 2019,
    duration_secs: 200,
    missing_at: null,
    ...over,
  }) as unknown as TrackRow;

const album = (id: number, kind: "album" | "single", title: string, count: number) =>
  ({ id, kind, title, album_artist: "The Glass Orchard", year: 2019, track_count: count }) as unknown as AlbumRow;

const member = (albumId: number, trackId: number, no: number) =>
  ({ album_id: albumId, track_id: trackId, track_no: no, disc_no: null }) as unknown as AlbumTrackRow;

const slot = (id: number, playlistId: number, trackId: number, position: number, missing = false) =>
  ({ id, playlist_id: playlistId, track_id: trackId, position, duration_secs: 600, missing_at: missing ? 1 : null }) as unknown as PlaylistTrackRow;

const playlist = (id: number, name: string | null, coverId: number | null = null) =>
  ({ id, name, cover_id: coverId, track_count: 0 }) as unknown as PlaylistRow;

function library(over: Partial<SpinLibrary> = {}): SpinLibrary {
  const tracks = [track(1), track(2), track(3, { missing_at: 5 }), track(4)];
  const albums = [album(10, "album", "Salt Meridian", 2), album(11, "album", "Gone Away", 1), album(12, "single", "Cold Open", 1)];
  return {
    albums,
    membership: [member(10, 2, 2), member(10, 1, 1), member(11, 3, 1), member(12, 4, 1)],
    trackById: new Map(tracks.map((row) => [row.id, row])),
    albumIndex: new Map([
      [1, albums[0]],
      [2, albums[0]],
      [3, albums[1]],
      [4, albums[2]],
    ]),
    playlists: [playlist(20, "Late night"), playlist(21, "Empty"), playlist(22, null, 7)],
    slots: [slot(1, 20, 1, 1), slot(2, 20, 4, 2), slot(3, 21, 3, 1, true), slot(4, 22, 2, 1)],
    albumEntries: [],
    orgReady: true,
    untitledAlbum: "Untitled album",
    untitledPlaylist: "Untitled playlist",
    ...over,
  };
}

describe("buildSpinPools", () => {
  it("takes albums with something present, their members in play order", () => {
    const { album: albums } = buildSpinPools(library());
    expect(albums.map((item) => item.key)).toEqual(["a10"]);
    expect(albums[0].trackIds).toEqual([1, 2]);
    expect(albums[0].durationSecs).toBe(400);
  });

  it("reads a single by its own title and plays its member track", () => {
    const { single } = buildSpinPools(library());
    expect(single).toHaveLength(1);
    expect(single[0]).toMatchObject({ key: "s12", title: "Cold Open", trackIds: [4] });
  });

  it("leaves out playlists with nothing present to play", () => {
    const { playlist: lists } = buildSpinPools(library());
    expect(lists.map((item) => item.key)).toEqual(["p20", "p22"]);
    expect(lists[1].title).toBe("Untitled playlist");
  });

  it("gives a playlist its bound cover, else a mosaic of its albums' covers", () => {
    const { playlist: lists } = buildSpinPools(library());
    expect(lists[0].art).toEqual({ kind: "mosaic", tiles: [{ kind: "album", id: 10 }, { kind: "album", id: 12 }] });
    expect(lists[1].art).toEqual({ kind: "playlist", id: 22 });
  });

  it("holds no playlist with album entries until the albums have loaded", () => {
    const entry = { id: 9, playlist_id: 21, album_id: 10, position: 1, keep_order: false };
    const lib = library({ orgReady: false, albumEntries: [entry] as never });
    expect(buildSpinPools(lib).playlist.map((item) => item.key)).toEqual(["p20", "p22"]);
  });
});

describe("mosaicTiles", () => {
  it("takes one tile per album and a loose track's own, four at most", () => {
    const albums = new Map([
      [1, album(10, "album", "A", 2)],
      [2, album(10, "album", "A", 2)],
    ]);
    expect(mosaicTiles([1, 2, 5, 6, 7, 8], albums)).toEqual([
      { kind: "album", id: 10 },
      { kind: "track", id: 5 },
      { kind: "track", id: 6 },
      { kind: "track", id: 7 },
    ]);
  });
});

describe("spinCaption", () => {
  const t = createT("en");
  const pools = buildSpinPools(library());

  it("names an album with its artist, year and size", () => {
    expect(spinCaption(pools.album[0], t)).toEqual({
      kicker: "Album",
      title: "Salt Meridian",
      line: "The Glass Orchard \u00b7 2019 \u00b7 2 tracks",
    });
  });

  it("names a playlist with its size and length", () => {
    expect(spinCaption(pools.playlist[0], t).line).toBe("2 tracks \u00b7 20 min");
  });

  it("says there is nothing to spin when there is no pick", () => {
    expect(spinCaption(null, t)).toEqual({
      kicker: "Spin an album",
      title: "Nothing to spin yet",
      line: "File an album, keep a single or make a playlist.",
    });
  });
});
