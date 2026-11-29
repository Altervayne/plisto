/*
 * The one place a track's shown rating is decided. The user's stars win when set (0 is a rating the user
 * cleared, so the file's own no longer shows); otherwise the file's stars show, 0 when it holds none.
 */

// -- Type Imports --
import type { TrackRow } from "../../types";

/** The rating a surface shows: whole stars (0 for unrated) and whether they come from the file. */
export interface ResolvedRating {
  stars: number;
  fromFile: boolean;
}

/** Resolves a track's stars. A row without the rating fields (a test row) reads as unrated. */
export function resolveRating(track: Pick<TrackRow, "raw_rating" | "stars">): ResolvedRating {
  if (track.stars != null) return { stars: track.stars, fromFile: false };
  const raw = track.raw_rating ?? 0;
  return { stars: raw, fromFile: raw > 0 };
}
