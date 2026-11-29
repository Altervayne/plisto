/*
 * Per-track rating selectors. The store selector packs the three values into one number, so a row
 * re-renders only when its own rating changes and the selector never returns a fresh object.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- State Imports --
import { useAppStore } from "../store";

// -- Utils Imports --
import { resolveRating } from "../../lib/ratings/resolveRating";
import { canRate } from "../../lib/ratings/ratingRows";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** The rating a surface shows for one track. */
export interface TrackRatingView {
  stars: number;
  fromFile: boolean;
  favourite: boolean;
}

const FILE_BIT = 1;
const HEART_BIT = 2;

/** Packs resolved stars, the from-file flag and the heart into one number; -1 for an unknown track. */
export function packRating(stars: number, fromFile: boolean, favourite: boolean): number {
  return stars * 4 + (favourite ? HEART_BIT : 0) + (fromFile ? FILE_BIT : 0);
}

/** Reverses `packRating`. */
export function unpackRating(packed: number): TrackRatingView {
  return {
    stars: packed < 0 ? 0 : packed >> 2,
    fromFile: packed >= 0 && (packed & FILE_BIT) !== 0,
    favourite: packed >= 0 && (packed & HEART_BIT) !== 0,
  };
}

// Id index per tracks array, rebuilt only when the store swaps the array.
const indexes = new WeakMap<TrackRow[], Map<number, TrackRow>>();

function trackIndex(tracks: TrackRow[]): Map<number, TrackRow> {
  let index = indexes.get(tracks);
  if (!index) {
    index = new Map(tracks.map((t) => [t.id, t]));
    indexes.set(tracks, index);
  }
  return index;
}

/** The loaded track with this id, through the shared id index; undefined when it is not loaded. */
export function loadedTrack(id: number): TrackRow | undefined {
  return trackIndex(useAppStore.getState().tracks).get(id);
}

/** The store selector for one track's packed rating; a primitive, so only that track's change re-renders. */
export const selectPackedRating =
  (id: number) =>
  (s: { tracks: TrackRow[] }): number => {
    const t = trackIndex(s.tracks).get(id);
    if (!t) return -1;
    const { stars, fromFile } = resolveRating(t);
    return packRating(stars, fromFile, t.favourite ?? false);
  };

/** A track's resolved rating and heart; unrated with no heart when the id is not loaded. */
export function useTrackRating(id: number): TrackRatingView {
  const packed = useAppStore(selectPackedRating(id));
  return useMemo(() => unpackRating(packed), [packed]);
}

/** The store selector for whether one track can be rated now: loaded, in the library and present. */
export const selectRateable =
  (id: number) =>
  (s: { tracks: TrackRow[] }): boolean => {
    const t = trackIndex(s.tracks).get(id);
    return t != null && canRate(t);
  };

/** Whether a track can be rated now; a gone, unloaded or opened-file id cannot. */
export function useRateable(id: number): boolean {
  return useAppStore(selectRateable(id));
}
