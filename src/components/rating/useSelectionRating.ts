/*
 * What the selection bar's Rate and Favourite act on: the selected tracks that can be rated now, how the
 * Favourite action reads, and the two writes with their undo pill.
 */

// -- State Imports --
import { useTracks } from "../../state/store";
import { heartTracks, rateTracks } from "../../state/ratings/applyRating";

// -- Utils Imports --
import { canRate } from "../../lib/ratings/ratingRows";
import { favouriteMode } from "../../lib/ratings/targets";

// -- Type Imports --
import type { FavouriteMode } from "../../lib/ratings/targets";
import type { TrackRow } from "../../types";

export interface SelectionRating {
  /** The selected tracks a rating can reach; gone and unloaded ones are left out. */
  rateable: TrackRow[];
  favouriteMode: FavouriteMode;
  rate: (stars: number) => Promise<void>;
  toggleFavourite: () => Promise<void>;
}

export function useSelectionRating(selection: ReadonlySet<number>): SelectionRating {
  const tracks = useTracks();
  const rateable = tracks.filter((t) => selection.has(t.id) && canRate(t));

  return {
    rateable,
    favouriteMode: favouriteMode(rateable),
    rate: (stars) => rateTracks(rateable, stars),
    toggleFavourite: () => heartTracks(rateable),
  };
}
