/*
 * The rating writes. A single-track rate or heart patches its row first, writes, and reloads the tracks
 * if the write fails; it is not undoable. A write over several tracks is one IPC call whose priors land
 * on the organize undo stack as one entry.
 */

// -- State Imports --
import { useAppStore } from "../store";
import { useOrganizeStore } from "../organize/store";
import { reportLibraryChange } from "../plugins/libraryWatch";

// -- Utils Imports --
import { canRate, changedPriors, withHeart, withStars } from "../../lib/ratings/ratingRows";
import { resolveRating } from "../../lib/ratings/resolveRating";

// -- IPC Imports --
import { setTrackFavourite, setTrackStars } from "../../lib/ipc";

// -- Type Imports --
import type { RatingPrior, RatingRow, TrackRow } from "../../types";

type RowBuilder = (track: TrackRow, now: number) => RatingRow;

// Patches the rateable tracks among `ids` that `unchanged` does not rule out, runs the write, then reports the change; a failed write
// reloads the tracks from the library. Resolves to the priors, or null when nothing was written.
async function write(
  ids: number[],
  build: RowBuilder,
  send: (ids: number[]) => Promise<RatingPrior[]>,
  unchanged: (track: TrackRow) => boolean = () => false,
): Promise<RatingPrior[] | null> {
  const app = useAppStore.getState();
  const wanted = new Set(ids);
  const now = Math.floor(Date.now() / 1000);
  const targets = app.tracks.filter((t) => wanted.has(t.id) && canRate(t) && !unchanged(t));
  if (targets.length === 0) return null;
  const sendIds = targets.map((t) => t.id);
  app.patchTrackRatings(targets.map((t) => build(t, now)));
  try {
    const priors = await send(sendIds);
    reportLibraryChange({ track_ids: sendIds, albums: false, playlists: false });
    return priors;
  } catch {
    await app.loadTracks();
    return null;
  }
}

// The ids among `ids` that name a loaded, rateable track.
function rateableIds(ids: number[]): number[] {
  const wanted = new Set(ids);
  return useAppStore.getState().tracks.filter((t) => wanted.has(t.id) && canRate(t)).map((t) => t.id);
}

// Clearing a track that shows no rating changes nothing visible, so it is not written.
const invisibleClear = (stars: number) => (t: TrackRow) => stars === 0 && resolveRating(t).stars === 0;

/** Sets one track's stars (0 clears). Not on the undo stack. */
export async function rateOne(id: number, stars: number): Promise<void> {
  await write([id], (t, now) => withStars(t, stars, now), (ids) => setTrackStars(ids, stars), invisibleClear(stars));
}

/** Hearts or un-hearts one track. Not on the undo stack. */
export async function heartOne(id: number, on: boolean): Promise<void> {
  await write([id], (t, now) => withHeart(t, on, now), (ids) => setTrackFavourite(ids, on), (t) => (t.favourite ?? false) === on);
}

// Records a multi-track write as one undo entry; resolves to how many tracks it changed.
function record(priors: RatingPrior[] | null): number {
  if (!priors) return 0;
  useOrganizeStore.getState().recordRatings(priors);
  return new Set(changedPriors(priors).map((p) => p.track_id)).size;
}

/** Sets the stars of several tracks in one write and one undo entry. Resolves to the tracks it recorded, 0 for a single track. */
export async function rateMany(ids: number[], stars: number): Promise<number> {
  const rateable = rateableIds(ids);
  if (rateable.length === 1) {
    await rateOne(rateable[0], stars);
    return 0;
  }
  return record(await write(rateable, (t, now) => withStars(t, stars, now), (sent) => setTrackStars(sent, stars), invisibleClear(stars)));
}

/** Hearts or un-hearts several tracks in one write and one undo entry. Resolves like `rateMany`. */
export async function heartMany(ids: number[], on: boolean): Promise<number> {
  const rateable = rateableIds(ids);
  if (rateable.length === 1) {
    await heartOne(rateable[0], on);
    return 0;
  }
  return record(
    await write(rateable, (t, now) => withHeart(t, on, now), (sent) => setTrackFavourite(sent, on), (t) => (t.favourite ?? false) === on),
  );
}
