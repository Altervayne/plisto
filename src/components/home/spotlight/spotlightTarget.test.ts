// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  RECENT_ALBUMS,
  parseSpotlightConfig,
  recentAlbums,
  resolveSpotlight,
  shownAlbums,
  standInConfig,
} from "./spotlightTarget";
import { LIMIT_ONE } from "../pinned/pinSearch";

// -- Type Imports --
import type { SpotlightConfig, SpotlightLibrary } from "./spotlightTarget";
import type { AlbumRow, PlaylistRow } from "../../../types";

const playlist = (id: number, created_at: number, over: Partial<PlaylistRow> = {}): PlaylistRow => ({
  id,
  name: `List ${id}`,
  description: null,
  cover_id: null,
  created_at,
  updated_at: created_at,
  track_count: 0,
  ...over,
});

const album = (id: number, created_at: number, over: Partial<AlbumRow> = {}): AlbumRow => ({
  id,
  title: `Album ${id}`,
  album_artist: null,
  year: null,
  genre: null,
  cover_id: null,
  kind: "album",
  track_count: 3,
  created_at,
  updated_at: created_at,
  ...over,
});

const lib = (over: Partial<SpotlightLibrary> = {}): SpotlightLibrary => ({
  ready: true,
  playlists: [playlist(1, 100), playlist(2, 200)],
  albums: [album(5, 50), album(6, 60, { track_count: 0 }), album(7, 70, { kind: "single" })],
  playlistHolds: (id) => id === 1,
  ...over,
});

const onPlaylist = (id: number, stamp: number): SpotlightConfig => ({ kind: "playlist", id, stamp });
const onAlbum = (id: number, stamp: number): SpotlightConfig => ({ kind: "album", id, stamp });

describe("resolveSpotlight", () => {
  it("is pending, never gone, until both the playlists and the albums have loaded", () => {
    expect(resolveSpotlight(onPlaylist(9, 1), lib({ ready: false }))).toEqual({ state: "pending" });
    expect(resolveSpotlight(onAlbum(9, 1), lib({ ready: false, playlists: [], albums: [] }))).toEqual({
      state: "pending",
    });
  });

  it("reads a playlist that holds something as live and an empty one as emptied", () => {
    expect(resolveSpotlight(onPlaylist(1, 100), lib())).toMatchObject({ state: "live", kind: "playlist" });
    expect(resolveSpotlight(onPlaylist(2, 200), lib())).toMatchObject({ state: "emptied", kind: "playlist" });
  });

  it("reads an album with members as live and one with none as emptied", () => {
    expect(resolveSpotlight(onAlbum(5, 50), lib())).toMatchObject({ state: "live", kind: "album" });
    expect(resolveSpotlight(onAlbum(6, 60), lib())).toMatchObject({ state: "emptied", kind: "album" });
  });

  it("reads a deleted target as gone, keeping the name it was picked under", () => {
    const config: SpotlightConfig = { kind: "playlist", id: 3, stamp: 300, name: "Late night" };
    expect(resolveSpotlight(config, lib())).toEqual({ state: "gone", kind: "playlist", name: "Late night" });
    expect(resolveSpotlight(onAlbum(99, 1), lib())).toEqual({ state: "gone", kind: "album", name: null });
  });

  it("reads a reused id as gone: the row at the id was created after the pick", () => {
    expect(resolveSpotlight(onPlaylist(1, 42), lib())).toMatchObject({ state: "gone", kind: "playlist" });
    expect(resolveSpotlight(onAlbum(5, 42), lib())).toMatchObject({ state: "gone", kind: "album" });
  });

  it("reads an album id that now names a single as gone", () => {
    expect(resolveSpotlight(onAlbum(7, 70), lib())).toMatchObject({ state: "gone", kind: "album" });
  });
});

describe("parseSpotlightConfig", () => {
  it("keeps a whole target and its name, and drops anything that names none", () => {
    expect(parseSpotlightConfig({ kind: "album", id: 5, stamp: 50, name: "Salt" })).toEqual({
      kind: "album",
      id: 5,
      stamp: 50,
      name: "Salt",
    });
    expect(parseSpotlightConfig({ kind: "single", id: 5, stamp: 50 })).toBeNull();
    expect(parseSpotlightConfig({ kind: "album", id: "5", stamp: 50 })).toBeNull();
    expect(parseSpotlightConfig({ kind: "album", id: 5 })).toBeNull();
    expect(parseSpotlightConfig(undefined)).toBeNull();
  });
});

describe("the picker stand-in", () => {
  it("shows the most recently updated playlist that holds something", () => {
    const library = lib({
      playlists: [playlist(1, 100, { updated_at: 500 }), playlist(2, 200, { updated_at: 900 }), playlist(3, 300)],
      playlistHolds: (id) => id !== 2,
    });
    expect(standInConfig(library, "Untitled")).toMatchObject({ kind: "playlist", id: 1 });
  });

  it("falls back to the newest album, never a single, then to nothing", () => {
    const albumsOnly = lib({ playlistHolds: () => false });
    expect(standInConfig(albumsOnly, "Untitled")).toMatchObject({ kind: "album", id: 6 });
    expect(standInConfig(lib({ playlists: [], albums: [album(7, 70, { kind: "single" })] }), "Untitled")).toBeNull();
  });

  it("lists albums newest first with singles left out", () => {
    expect(recentAlbums(lib().albums).map((a) => a.id)).toEqual([6, 5]);
  });
});

describe("the Albums tab", () => {
  const many = recentAlbums(
    Array.from({ length: 4000 }, (_, i) => album(i + 1, i + 1, { title: i % 2 === 0 ? "Salt" : "Harbour" })),
  );

  it("lists the most recently added before anything is typed", () => {
    expect(shownAlbums(many, "", "Untitled").map((a) => a.id)).toEqual([4000, 3999, 3998, 3997, 3996, 3995, 3994]);
    expect(RECENT_ALBUMS).toBe(7);
  });

  it("caps the matches of a query over every album, newest first", () => {
    const shown = shownAlbums(many, "s", "Untitled");
    expect(shown).toHaveLength(LIMIT_ONE);
    expect(shown[0].id).toBe(3999);
    expect(shown.every((a) => a.title === "Salt")).toBe(true);
  });

  it("matches the artist as well as the title", () => {
    const rows = [album(1, 1, { title: "Tern", album_artist: "The Glass Orchard" })];
    expect(shownAlbums(rows, "orchard", "Untitled")).toHaveLength(1);
    expect(shownAlbums(rows, "xyz", "Untitled")).toEqual([]);
  });
});
