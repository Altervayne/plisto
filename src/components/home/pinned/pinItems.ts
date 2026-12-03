/*
 * A pinned box's items as the layouts draw them. Pure over the loaded library rows: each stored item is
 * a track or an album, resolved against the track and album indexes. A track whose album is a single
 * reads as that single, an album item keeps its members in play order, and an item whose row is not
 * loaded yet is left out rather than drawn blank. Also the counts a box head and a playlist copy report.
 */

// -- Unit Imports --
import { albumItem, singleItem, trackItem } from "../items/homeItem";
import { compareMemberOrder } from "../../albums/albumLayout";
import { buildAlbumIndex } from "../../tracks/trackAlbum";

// -- Type Imports --
import type { HomeItem } from "../items/homeItem";
import type {
  AlbumRow,
  AlbumTrackRow,
  PinItemRow,
  PinRow,
  PlaylistAlbumEntryRow,
  PlaylistTrackRow,
  TrackRow,
} from "../../../types";

/** The library rows an item resolves against, indexed once per library change. */
export interface PinLookup {
  trackById: Map<number, TrackRow>;
  albumById: Map<number, AlbumRow>;
  /** A track's filed album, the walls' reading. */
  albumIndex: Map<number, AlbumRow>;
  /** Membership rows grouped by album, in no order. */
  membersByAlbum: Map<number, AlbumTrackRow[]>;
}

export function buildPinLookup(
  tracks: TrackRow[],
  albums: AlbumRow[],
  membership: AlbumTrackRow[],
): PinLookup {
  const membersByAlbum = new Map<number, AlbumTrackRow[]>();
  for (const row of membership) {
    const list = membersByAlbum.get(row.album_id);
    if (list) list.push(row);
    else membersByAlbum.set(row.album_id, [row]);
  }
  return {
    trackById: new Map(tracks.map((track) => [track.id, track] as const)),
    albumById: new Map(albums.map((album) => [album.id, album] as const)),
    albumIndex: buildAlbumIndex(membership, albums),
    membersByAlbum,
  };
}

/** An album's present member tracks in play order. */
export function membersOf(lookup: PinLookup, albumId: number): TrackRow[] {
  const rows = [...(lookup.membersByAlbum.get(albumId) ?? [])].sort(compareMemberOrder);
  return rows.flatMap((row) => lookup.trackById.get(row.track_id) ?? []);
}

/** One stored item with the Home item it draws as. */
export interface PinEntry {
  row: PinItemRow;
  item: HomeItem;
}

/** The item for a stored row, or null when its track or album is not loaded. */
function resolveRow(row: PinItemRow, lookup: PinLookup, untitled: string): HomeItem | null {
  if (row.track_id != null) {
    const track = lookup.trackById.get(row.track_id);
    if (!track) return null;
    const album = lookup.albumIndex.get(track.id);
    return album?.kind === "single" ? singleItem(album, track) : trackItem(track, lookup.albumIndex);
  }
  const album = row.album_id != null ? lookup.albumById.get(row.album_id) : undefined;
  if (!album) return null;
  const members = membersOf(lookup, album.id);
  if (album.kind === "single") return members[0] ? singleItem(album, members[0]) : null;
  return albumItem(album, members, untitled);
}

/** A box's entries in the order given, each keyed by its stored row so a repeat never collides. */
export function resolvePinItems(rows: PinItemRow[], lookup: PinLookup, untitled: string): PinEntry[] {
  const entries: PinEntry[] = [];
  for (const row of rows) {
    const item = resolveRow(row, lookup, untitled);
    if (item) entries.push({ row, item: { ...item, key: `p${row.id}` } });
  }
  return entries;
}

/** What the head counts: every item, and how many of them are gone from disk. */
export function pinCounts(entries: readonly PinEntry[]): { total: number; gone: number } {
  return { total: entries.length, gone: entries.filter((entry) => entry.item.gone).length };
}

/** What a stored row stands for, as the add flows key it: a track or an album by its id. */
export function rowKey(row: Pick<PinItemRow, "track_id" | "album_id">): string {
  return row.track_id != null ? `track:${row.track_id}` : `album:${row.album_id}`;
}

/** The stored row ids a box holds by `rowKey`, the first of a repeated item. */
export function presentRows(rows: readonly PinItemRow[]): Map<string, number> {
  const present = new Map<string, number>();
  for (const row of rows) {
    const key = rowKey(row);
    if (!present.has(key)) present.set(key, row.id);
  }
  return present;
}

/** The ids in a new order after `activeId` is dropped on `overId`. Unchanged when either is absent. */
export function movedIds(ids: readonly number[], activeId: number, overId: number): number[] {
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return [...ids];
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** A playlist's entries: its track slots and its album entries, and their sum. */
export interface PlaylistEntryCounts {
  tracks: number;
  albums: number;
  items: number;
}

export function playlistEntryCounts(
  playlistId: number,
  slots: readonly PlaylistTrackRow[],
  entries: readonly PlaylistAlbumEntryRow[],
): PlaylistEntryCounts {
  const tracks = slots.filter((slot) => slot.playlist_id === playlistId).length;
  const albums = entries.filter((entry) => entry.playlist_id === playlistId).length;
  return { tracks, albums, items: tracks + albums };
}

/** How many of a playlist's entries a box already holds, by track and by album. */
export function playlistOverlap(
  playlistId: number,
  slots: readonly PlaylistTrackRow[],
  entries: readonly PlaylistAlbumEntryRow[],
  box: readonly PinItemRow[],
): number {
  const tracks = new Set(box.flatMap((row) => (row.track_id != null ? [row.track_id] : [])));
  const albums = new Set(box.flatMap((row) => (row.album_id != null ? [row.album_id] : [])));
  const seen = new Set<string>();
  for (const slot of slots) {
    if (slot.playlist_id === playlistId && tracks.has(slot.track_id)) seen.add(`t${slot.track_id}`);
  }
  for (const entry of entries) {
    if (entry.playlist_id === playlistId && albums.has(entry.album_id)) seen.add(`a${entry.album_id}`);
  }
  return seen.size;
}

/** What removing a box from Home does: nothing before the pins load, at once when empty, else ask. */
export type RemovalPlan = { kind: "skip" } | { kind: "now" } | { kind: "ask"; name: string; count: number };

export function removalPlan(
  pins: readonly PinRow[],
  items: readonly PinItemRow[],
  ready: boolean,
  pinId: number,
): RemovalPlan {
  const pin = pins.find((row) => row.id === pinId);
  if (!ready || !pin) return { kind: "skip" };
  const count = items.filter((row) => row.pin_id === pinId).length;
  return count === 0 ? { kind: "now" } : { kind: "ask", name: pin.label, count };
}

/** The tracks a Play all sends: every present member of every item, in box order. */
export function playableTrackIds(items: readonly HomeItem[], lookup: PinLookup): number[] {
  return items.flatMap((item) =>
    item.gone ? [] : item.trackIds.filter((id) => lookup.trackById.get(id)?.missing_at == null),
  );
}

/** A name cut to `max` characters (code points, as the table counts them), not UTF-16 units. */
export function capName(name: string, max: number): string {
  const chars = Array.from(name);
  return chars.length <= max ? name : chars.slice(0, max).join("");
}

/** The add popover's toggle for one thing: whether the box holds it, and the stored row to remove. */
export function toggleState(
  rows: readonly PinItemRow[],
  key: string,
): { done: boolean; rowId: number | null } {
  const rowId = presentRows(rows).get(key) ?? null;
  return { done: rowId != null, rowId };
}
