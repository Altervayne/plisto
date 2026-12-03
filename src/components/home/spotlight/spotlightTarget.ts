/*
 * What a Spotlight box shows: its config as saved in the layout, and the read of that config against the
 * loaded playlists and albums. A target is matched by id and by its creation stamp, so an id the database
 * has handed to a newer row reads as gone rather than showing someone else's list. Nothing reads as gone
 * before both stores have loaded. Pure over the rows.
 */

// -- Unit Imports --
import { LIMIT_ONE } from "../pinned/pinSearch";
import { searchFold } from "../../../lib/fold";

// -- Type Imports --
import type { BoxConfig } from "../boxCatalog";
import type { AlbumRow, PlaylistRow } from "../../../types";

/** What a Spotlight can follow. Singles are left out: one track has nothing to follow. */
export type SpotlightKind = "playlist" | "album";

/** A Spotlight's saved config. */
export type SpotlightConfig = {
  kind: SpotlightKind;
  id: number;
  /** The target's `created_at` when it was picked. */
  stamp: number;
  /** The target's name when it was picked: what a gone box still calls it. */
  name?: string;
};

/** A Spotlight's target as it stands. */
export type SpotlightTarget =
  | { state: "pending" }
  | { state: "gone"; kind: SpotlightKind; name: string | null }
  | { state: "live" | "emptied"; kind: "playlist"; playlist: PlaylistRow }
  | { state: "live" | "emptied"; kind: "album"; album: AlbumRow };

/** The rows a target resolves against. */
export interface SpotlightLibrary {
  /** True once both the playlists and the albums have loaded. */
  ready: boolean;
  playlists: readonly PlaylistRow[];
  albums: readonly AlbumRow[];
  /** Whether a playlist holds any track slot or album entry. */
  playlistHolds: (id: number) => boolean;
}

const isWhole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

/** A stored config read back, or null when it names no target. */
export function spotlightConfig(raw: unknown): SpotlightConfig | null {
  if (raw == null || typeof raw !== "object") return null;
  const fields = raw as Record<string, unknown>;
  if (fields.kind !== "playlist" && fields.kind !== "album") return null;
  if (!isWhole(fields.id) || !isWhole(fields.stamp)) return null;
  const config: SpotlightConfig = { kind: fields.kind, id: fields.id, stamp: fields.stamp };
  if (typeof fields.name === "string") config.name = fields.name;
  return config;
}

/** The catalog's config reader: a Spotlight that names no target is dropped from the layout. */
export function parseSpotlightConfig(raw: unknown): BoxConfig | null {
  return spotlightConfig(raw);
}

/** The config that points at a playlist. */
export function playlistConfig(playlist: PlaylistRow, untitled: string): SpotlightConfig {
  return { kind: "playlist", id: playlist.id, stamp: playlist.created_at, name: playlist.name ?? untitled };
}

/** The config that points at an album. */
export function albumConfig(album: AlbumRow, untitled: string): SpotlightConfig {
  return { kind: "album", id: album.id, stamp: album.created_at, name: album.title ?? untitled };
}

/** Whether two configs point at the same row. */
export function sameTarget(a: SpotlightConfig | null, b: SpotlightConfig | null): boolean {
  return a != null && b != null && a.kind === b.kind && a.id === b.id && a.stamp === b.stamp;
}

/** Albums newest first, singles left out: the order the Albums tab lists them in. */
export function recentAlbums(albums: readonly AlbumRow[]): AlbumRow[] {
  return albums.filter((album) => album.kind === "album").sort((a, b) => b.created_at - a.created_at || b.id - a.id);
}

/** How many albums the Albums tab lists before anything is typed. */
export const RECENT_ALBUMS = 7;

/**
 * The rows the Albums tab lists: the most recently added until a query is typed, then the matches over
 * every album, newest first and capped as a pinned search caps one kind. `query` is already folded.
 */
export function shownAlbums(newestFirst: readonly AlbumRow[], query: string, untitled: string): AlbumRow[] {
  if (!query) return newestFirst.slice(0, RECENT_ALBUMS);
  const matches: AlbumRow[] = [];
  for (const album of newestFirst) {
    if (!searchFold(`${album.title ?? untitled} ${album.album_artist ?? ""}`).includes(query)) continue;
    matches.push(album);
    if (matches.length === LIMIT_ONE) break;
  }
  return matches;
}

/**
 * What the picker's preview shows: the most recently updated playlist holding something, else the most
 * recently added album, else nothing.
 */
export function standInConfig(lib: SpotlightLibrary, untitled: string): SpotlightConfig | null {
  let playlist: PlaylistRow | null = null;
  for (const row of lib.playlists) {
    if (!lib.playlistHolds(row.id)) continue;
    if (!playlist || row.updated_at > playlist.updated_at) playlist = row;
  }
  if (playlist) return playlistConfig(playlist, untitled);
  const album = recentAlbums(lib.albums)[0];
  return album ? albumConfig(album, untitled) : null;
}

/**
 * The config read against the library. Pending until both stores have loaded. A row at the id with
 * another stamp, or an album id that now names a single, is gone. A target that exists and holds
 * nothing is emptied.
 */
export function resolveSpotlight(config: SpotlightConfig | null, lib: SpotlightLibrary): SpotlightTarget {
  if (!lib.ready) return { state: "pending" };
  if (!config) return { state: "gone", kind: "playlist", name: null };
  const gone = { state: "gone", kind: config.kind, name: config.name ?? null } as const;
  if (config.kind === "playlist") {
    const playlist = lib.playlists.find((row) => row.id === config.id);
    if (!playlist || playlist.created_at !== config.stamp) return gone;
    return { state: lib.playlistHolds(playlist.id) ? "live" : "emptied", kind: "playlist", playlist };
  }
  const album = lib.albums.find((row) => row.id === config.id);
  if (!album || album.kind !== "album" || album.created_at !== config.stamp) return gone;
  return { state: album.track_count > 0 ? "live" : "emptied", kind: "album", album };
}
