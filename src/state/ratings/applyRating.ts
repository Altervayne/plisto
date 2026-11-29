/*
 * The rating writes the keys and the selection bar share: stars or a heart over a set of rateable tracks,
 * with the undo pill for a write that reaches more than one. Pressing the user's own current value writes
 * nothing, as a click on that star does; a file rating is replaced by the user's.
 */

// -- State Imports --
import { useAppStore } from "../store";
import { heartMany, rateMany } from "./actions";
import { announceHearted, announceRated } from "./rateToast";

// -- Utils Imports --
import { canRate } from "../../lib/ratings/ratingRows";
import { nextFavourite, starWriteIds } from "../../lib/ratings/targets";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** The loaded, present library tracks among `ids`. */
export function rateableTracks(ids: Iterable<number>): TrackRow[] {
  const wanted = new Set(ids);
  return useAppStore.getState().tracks.filter((t) => wanted.has(t.id) && canRate(t));
}

/** Sets `stars` (0 clears) on the tracks. */
export async function rateTracks(tracks: TrackRow[], stars: number): Promise<void> {
  const ids = stars === 0 ? tracks.map((t) => t.id) : starWriteIds(tracks, stars);
  announceRated(await rateMany(ids, stars), stars);
}

/** Hearts the tracks, or un-hearts them when every one is already hearted. */
export async function heartTracks(tracks: TrackRow[]): Promise<void> {
  const on = nextFavourite(tracks);
  announceHearted(
    await heartMany(
      tracks.map((t) => t.id),
      on,
    ),
    on,
  );
}
