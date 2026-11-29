/*
 * What the selection bar's Rate and Favourite act on: the selected tracks that can be rated now, how the
 * Favourite action reads, and the two writes with their undo pill.
 */

// -- State Imports --
import { useTracks } from "../../state/store";
import { heartMany, rateMany } from "../../state/ratings/actions";
import { announceHearted, announceRated } from "../../state/ratings/rateToast";

// -- Utils Imports --
import { canRate } from "../../lib/ratings/ratingRows";
import { favouriteMode, nextFavourite, starWriteIds } from "../../lib/ratings/targets";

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
  const heartAll = nextFavourite(rateable);
  const ids = rateable.map((t) => t.id);

  return {
    rateable,
    favouriteMode: favouriteMode(rateable),
    rate: async (stars) => announceRated(await rateMany(stars === 0 ? ids : starWriteIds(rateable, stars), stars), stars),
    toggleFavourite: async () => announceHearted(await heartMany(ids, heartAll), heartAll),
  };
}
