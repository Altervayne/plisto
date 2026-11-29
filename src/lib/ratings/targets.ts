/*
 * The pure rules behind rating several tracks at once: which tracks an action reaches, what a heart
 * toggle does to a mixed set, and what the rate control shows for it.
 */

// -- Utils Imports --
import { resolveRating } from "./resolveRating";
import { starClick } from "./starClick";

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

/** How the Favourite action reads: a plain heart, a heart over a selection that already has some, or its removal. */
export type FavouriteMode = "favourite" | "favouriteAll" | "remove";

/** The mode of the Favourite action over these tracks, following the "Favourite all" rule. */
export function favouriteMode(tracks: Pick<TrackRow, "favourite">[]): FavouriteMode {
  if (!nextFavourite(tracks)) return "remove";
  return tracks.some((t) => t.favourite) ? "favouriteAll" : "favourite";
}

/** The ids a click on star `n` writes: each track decides alone, so a file rating of the same count is replaced and a user one is kept. */
export function starWriteIds(tracks: Pick<TrackRow, "id" | "raw_rating" | "stars">[], n: number): number[] {
  return tracks.filter((t) => starClick(resolveRating(t), n) != null).map((t) => t.id);
}

/** The distinct resolved stars across the tracks, most stars first and unrated (0) last. */
export function distinctStars(tracks: Pick<TrackRow, "raw_rating" | "stars">[]): number[] {
  const seen = new Set(tracks.map((t) => resolveRating(t).stars));
  return [...seen].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : b - a));
}
