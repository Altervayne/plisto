/*
 * The pure rules behind rating several tracks at once: which tracks an action reaches, what a heart
 * toggle does to a mixed set, and what the rate control shows for it.
 */

// -- Utils Imports --
import { resolveRating } from "./resolveRating";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** The tracks a rating action reaches: the selection when the focused track is in it, else that track alone. */
export function ratingTargets(focusedId: number | null, selection: ReadonlySet<number>): number[] {
  if (focusedId == null) return [];
  return selection.has(focusedId) ? [...selection] : [focusedId];
}

/** The heart value "Favourite all" writes: on while any track is not hearted, off only when all are. */
export function nextFavourite(tracks: Pick<TrackRow, "favourite">[]): boolean {
  return tracks.length === 0 || tracks.some((t) => !t.favourite);
}

/** The stars every track shares, or "mixed" when their resolved stars differ; null for no tracks. */
export function mixedStars(tracks: Pick<TrackRow, "raw_rating" | "stars">[]): number | "mixed" | null {
  if (tracks.length === 0) return null;
  const first = resolveRating(tracks[0]).stars;
  return tracks.every((t) => resolveRating(t).stars === first) ? first : "mixed";
}
