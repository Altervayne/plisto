/*
 * The Rating filter facet: its fixed values in menu order and the match test over resolved stars and the
 * favourite flag. "N+" is a threshold, so "4+" includes 5; unrated reads the resolved value, so a cleared
 * file rating counts as unrated.
 */

// -- Utils Imports --
import { resolveRating } from "./resolveRating";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** The Rating facet values in menu order. */
export const RATING_FACET_VALUES = ["5", "4+", "3+", "unrated", "favourite"];

/** Whether a track satisfies one Rating value. An unknown value matches nothing. */
function matchesRatingValue(track: TrackRow, value: string): boolean {
  const { stars } = resolveRating(track);
  switch (value) {
    case "5":
      return stars === 5;
    case "4+":
      return stars >= 4;
    case "3+":
      return stars >= 3;
    case "unrated":
      return stars === 0;
    case "favourite":
      return track.favourite === true;
    default:
      return false;
  }
}

/** Whether a track matches any of the chosen Rating values. */
export function ratingMatches(track: TrackRow, values: Set<string>): boolean {
  for (const value of values) if (matchesRatingValue(track, value)) return true;
  return false;
}
