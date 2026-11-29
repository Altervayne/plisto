/*
 * The Favourites list: derived from the loaded tracks, never stored. Newest heart first; a favourite
 * whose file went missing stays listed (dimmed by its row) until it is purged.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- State Imports --
import { useTracks } from "../store";

// -- Utils Imports --
import { queuePlaylistName } from "../player/queuePlaylist";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** The hearted tracks, newest `favourite_at` first; equal stamps keep the library order. */
export function favouriteTracks(tracks: TrackRow[]): TrackRow[] {
  return tracks
    .filter((track) => track.favourite === true)
    .sort((a, b) => (b.favourite_at ?? 0) - (a.favourite_at ?? 0));
}

/** The ids of the favourites a queue can play: gone sources are skipped, list order kept. */
export function playableFavouriteIds(favourites: TrackRow[]): number[] {
  return favourites.filter((track) => track.missing_at == null).map((track) => track.id);
}

/** A random queue index to start a shuffled play on; the engine pins the chosen track first. */
export function shuffleStartIndex(count: number, random: () => number = Math.random): number {
  return Math.min(count - 1, Math.floor(random() * count));
}

/** The Favourites list, rebuilt only when the loaded tracks change. */
export function useFavourites(): TrackRow[] {
  const tracks = useTracks();
  return useMemo(() => favouriteTracks(tracks), [tracks]);
}

/**
 * Snapshots the playable favourites, in list order, into a new ordinary playlist named from `label` and
 * the date. Resolves to the new playlist's id, or null when there is nothing to save. A failed fill
 * deletes the empty playlist it created and rethrows.
 */
export async function saveFavouritesAsPlaylist(
  favourites: TrackRow[],
  label: string,
  now: Date,
  create: (name: string | null) => Promise<number>,
  addTracks: (playlistId: number, trackIds: number[]) => Promise<void>,
  remove: (playlistId: number) => Promise<void>,
): Promise<number | null> {
  const ids = playableFavouriteIds(favourites);
  if (ids.length === 0) return null;
  const playlistId = await create(queuePlaylistName(label, now));
  try {
    await addTracks(playlistId, ids);
  } catch (error) {
    await remove(playlistId).catch(() => {});
    throw error;
  }
  return playlistId;
}
