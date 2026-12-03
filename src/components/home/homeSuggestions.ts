/*
 * The Home suggestion derivations: pure reads over the loaded library and the play-log rows the boxes
 * already hold. No React, no store, no scores - one honest continuation and a couple of artist reads,
 * so the components stay thin and the rules live in one tested place. A missing-source track (missing_at
 * set) never surfaces as a suggestion, matching the wall.
 */

// -- Unit Imports --
import { EMPTY_INDEX, isMissingMetadata, resolveFacet } from "../tracks/trackFacets";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../types";

/** A track plays only while its source is present. */
function playable(track: TrackRow): boolean {
  return track.missing_at == null;
}

/**
 * How many tracks lack the metadata export needs, through the one predicate the All Tracks filter
 * shares, so the box count and the filtered list never disagree.
 */
export function countMissingMetadata(tracks: TrackRow[], index = EMPTY_INDEX): number {
  let count = 0;
  for (const track of tracks) {
    if (isMissingMetadata(track, index)) count += 1;
  }
  return count;
}

/** Why a continuation was picked: the next track in the seed's album, or another by its artist. */
export type PlayNextReason =
  | { kind: "album"; album: string }
  | { kind: "artist"; artist: string };

/** A continuation: the track to play next and the reason that names it on the box. */
export interface PlayNext {
  track: TrackRow;
  reason: PlayNextReason;
}

/**
 * The one continuation to offer after the seed, or null, paired with why it was chosen. Album-next
 * first: the first playable track after the seed within its album order, named by the seed's album.
 * Else another playable track by the seed's resolved artist, skipping the seed and anything played
 * recently, named by that artist. Else nothing - never a fabricated fallback. `seedAlbumTracks` is the
 * seed's album in play order (empty when the seed is loose); `artistTracks` its resolved-artist
 * candidates drawn from the index. `albumIndex` joins the seed's album so its label shows the real album
 * name when the seed is a member.
 */
export function pickPlayNext(
  seed: TrackRow,
  seedAlbumTracks: TrackRow[],
  artistTracks: TrackRow[],
  recentIds: readonly number[],
  albumIndex: Map<number, AlbumRow> = EMPTY_INDEX,
): PlayNext | null {
  const seedIndex = seedAlbumTracks.findIndex((t) => t.id === seed.id);
  if (seedIndex >= 0) {
    for (let i = seedIndex + 1; i < seedAlbumTracks.length; i += 1) {
      if (playable(seedAlbumTracks[i])) {
        return {
          track: seedAlbumTracks[i],
          reason: { kind: "album", album: resolveFacet(seed, "album", albumIndex) ?? "" },
        };
      }
    }
  }
  const skip = new Set<number>(recentIds);
  skip.add(seed.id);
  for (const track of artistTracks) {
    if (playable(track) && !skip.has(track.id)) {
      return { track, reason: { kind: "artist", artist: resolveFacet(seed, "artist") ?? "" } };
    }
  }
  return null;
}

/**
 * The artist appearing most across the given rows, by resolved name, or null when none carry one. Rows
 * are read newest-first, so a tie favors the more recently played artist. Fed the recent plays, this is
 * the artist the user has been listening to - a full album of one artist takes it, where the single
 * most-played track never would once an old favorite pins the top.
 */
export function dominantArtist(rows: TrackRow[]): string | null {
  const counts = new Map<string, number>();
  let best: string | null = null;
  let bestCount = 0;
  for (const row of rows) {
    const artist = resolveFacet(row, "artist");
    if (!artist) continue;
    const next = (counts.get(artist) ?? 0) + 1;
    counts.set(artist, next);
    if (next > bestCount) {
      best = artist;
      bestCount = next;
    }
  }
  return best;
}

/**
 * Up to `limit` playable tracks whose resolved artist matches, in index order, skipping missing-source
 * and any excluded id.
 */
export function tracksByArtist(
  tracks: TrackRow[],
  artist: string,
  limit: number,
  excludeIds: readonly number[] = [],
): TrackRow[] {
  const skip = new Set<number>(excludeIds);
  const out: TrackRow[] = [];
  for (const track of tracks) {
    if (out.length >= limit) break;
    if (!playable(track) || skip.has(track.id)) continue;
    if (resolveFacet(track, "artist") === artist) out.push(track);
  }
  return out;
}

/** Whether `a` was added after `b`: newer first, ties by the higher id. */
function addedAfter(a: TrackRow, b: TrackRow): boolean {
  const x = a.added_at as number;
  const y = b.added_at as number;
  return x !== y ? x > y : a.id > b.id;
}

let recentlyAddedCache: { tracks: TrackRow[]; limit: number; result: TrackRow[] } | null = null;

/**
 * The `limit` most recently added playable tracks, newest first, ties by id descending. A track with no
 * `added_at` is left out, so a library upgraded today never fills the box with the last folder a scan
 * walked. One pass keeping a small sorted top-K; the last answer is kept per tracks array, so a rerender
 * over the same library costs nothing.
 */
export function recentlyAddedTracks(tracks: TrackRow[], limit: number): TrackRow[] {
  if (recentlyAddedCache?.tracks === tracks && recentlyAddedCache.limit === limit) {
    return recentlyAddedCache.result;
  }
  const top: TrackRow[] = [];
  for (const track of tracks) {
    if (track.added_at == null || !playable(track)) continue;
    if (top.length === limit && !addedAfter(track, top[top.length - 1])) continue;
    let at = top.length;
    while (at > 0 && addedAfter(track, top[at - 1])) at -= 1;
    top.splice(at, 0, track);
    if (top.length > limit) top.pop();
  }
  recentlyAddedCache = { tracks, limit, result: top };
  return top;
}
