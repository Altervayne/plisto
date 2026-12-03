/*
 * What a Spin box can land on: filed albums, singles and playlists, each flattened to what the caption,
 * the sleeve and a play need. Pure over the loaded library rows. An album or single whose files are all
 * gone, and a playlist with nothing present to play, are left out: a spin never lands on silence.
 */

// -- Unit Imports --
import { expandPlaylist, expansionSeconds, groupMembers } from "../../playlists/playlistExpand";
import { compareMemberOrder } from "../../albums/albumLayout";

// -- Type Imports --
import type { SpinKind } from "./spinKinds";
import type {
  AlbumRow,
  AlbumTrackRow,
  PlaylistAlbumEntryRow,
  PlaylistRow,
  PlaylistTrackRow,
  TrackRow,
} from "../../../types";

/** One cover tile of a playlist mosaic: a filed album's cover or a loose track's own. */
export interface SpinTile {
  kind: "album" | "track";
  id: number;
}

/** Where a sleeve's art comes from: an album's cover, a playlist's bound cover, or a mosaic of its tracks. */
export type SpinArtSource =
  | { kind: "album"; id: number }
  | { kind: "playlist"; id: number }
  | { kind: "mosaic"; tiles: SpinTile[] };

/** One thing a spin can land on. */
export interface SpinItem {
  /** The kind's letter and the row id, unique across kinds. */
  key: string;
  kind: SpinKind;
  id: number;
  title: string;
  artist: string;
  year: number | null;
  trackCount: number;
  /** The present length in seconds. */
  durationSecs: number;
  /** Every member in play order; what the recent-plays check reads. */
  trackIds: number[];
  art: SpinArtSource;
}

/** Each kind's candidates. */
export type SpinPools = Record<SpinKind, SpinItem[]>;

/** How many tiles a playlist mosaic holds. */
const MOSAIC_TILES = 4;

/** The library rows the pools read. */
export interface SpinLibrary {
  albums: AlbumRow[];
  membership: AlbumTrackRow[];
  trackById: Map<number, TrackRow>;
  /** A track's filed album, the walls' reading. */
  albumIndex: Map<number, AlbumRow>;
  playlists: PlaylistRow[];
  slots: PlaylistTrackRow[];
  albumEntries: PlaylistAlbumEntryRow[];
  orgReady: boolean;
  untitledAlbum: string;
  untitledPlaylist: string;
}

const present = (row: { missing_at: number | null }) => row.missing_at == null;

/** An album or single row over its members, or null when none is present. */
function containerItem(album: AlbumRow, members: TrackRow[], untitled: string): SpinItem | null {
  if (!members.some(present)) return null;
  const single = album.kind === "single";
  const lead = members[0];
  return {
    key: `${single ? "s" : "a"}${album.id}`,
    kind: single ? "single" : "album",
    id: album.id,
    title: single ? (lead.title_edit ?? album.title ?? lead.raw_title ?? lead.filename) : (album.title ?? untitled),
    artist: (single ? lead.artist_edit : null) ?? album.album_artist ?? lead.raw_artist ?? "",
    year: album.year ?? (single ? (lead.year_edit ?? lead.raw_year) : null),
    trackCount: album.track_count,
    durationSecs: members.filter(present).reduce((sum, row) => sum + (row.duration_secs ?? 0), 0),
    trackIds: members.map((row) => row.id),
    art: { kind: "album", id: album.id },
  };
}

/** The first few distinct covers a playlist's tracks show, one per filed album. */
export function mosaicTiles(trackIds: readonly number[], albumIndex: Map<number, AlbumRow>): SpinTile[] {
  const tiles: SpinTile[] = [];
  const seen = new Set<string>();
  for (const id of trackIds) {
    const album = albumIndex.get(id);
    const tile: SpinTile = album ? { kind: "album", id: album.id } : { kind: "track", id };
    const key = `${tile.kind}${tile.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tiles.push(tile);
    if (tiles.length === MOSAIC_TILES) break;
  }
  return tiles;
}

/** Groups rows by a numeric key, keeping their order. */
function groupBy<T>(rows: readonly T[], keyOf: (row: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Every candidate in the library, by kind. */
export function buildSpinPools(lib: SpinLibrary): SpinPools {
  const pools: SpinPools = { album: [], single: [], playlist: [] };
  const membersByAlbum = groupBy(lib.membership, (row) => row.album_id);

  for (const album of lib.albums) {
    const rows = [...(membersByAlbum.get(album.id) ?? [])].sort(compareMemberOrder);
    const members = rows.flatMap((row) => lib.trackById.get(row.track_id) ?? []);
    const item = containerItem(album, members, lib.untitledAlbum);
    if (item) pools[item.kind].push(item);
  }

  const members = groupMembers(lib.membership);
  const slotsByList = groupBy(lib.slots, (slot) => slot.playlist_id);
  const entriesByList = groupBy(lib.albumEntries, (entry) => entry.playlist_id);
  for (const playlist of lib.playlists) {
    const expansion = expandPlaylist(
      slotsByList.get(playlist.id) ?? [],
      entriesByList.get(playlist.id) ?? [],
      members,
      { orgReady: lib.orgReady, presentOnly: true },
    );
    if (!expansion.ready || expansion.ids.length === 0) continue;
    pools.playlist.push({
      key: `p${playlist.id}`,
      kind: "playlist",
      id: playlist.id,
      title: playlist.name || lib.untitledPlaylist,
      artist: "",
      year: null,
      trackCount: expansion.count ?? expansion.ids.length,
      durationSecs: expansionSeconds(expansion) ?? 0,
      trackIds: expansion.ids,
      art:
        playlist.cover_id != null
          ? { kind: "playlist", id: playlist.id }
          : { kind: "mosaic", tiles: mosaicTiles(expansion.ids, lib.albumIndex) },
    });
  }
  return pools;
}
