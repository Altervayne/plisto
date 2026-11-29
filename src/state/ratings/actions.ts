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
import { canRate, withHeart, withStars } from "../../lib/ratings/ratingRows";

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

/** Sets one track's stars (0 clears). Not on the undo stack. */
export async function rateOne(id: number, stars: number): Promise<void> {
  await write([id], (t, now) => withStars(t, stars, now), (ids) => setTrackStars(ids, stars));
}

/** Hearts or un-hearts one track. Not on the undo stack. */
export async function heartOne(id: number, on: boolean): Promise<void> {
  await write([id], (t, now) => withHeart(t, on, now), (ids) => setTrackFavourite(ids, on), (t) => (t.favourite ?? false) === on);
}

/** Sets the stars of several tracks in one write and one undo entry. */
export async function rateMany(ids: number[], stars: number): Promise<void> {
  const rateable = rateableIds(ids);
  if (rateable.length === 1) return rateOne(rateable[0], stars);
  const priors = await write(rateable, (t, now) => withStars(t, stars, now), (sent) => setTrackStars(sent, stars));
  if (priors) useOrganizeStore.getState().recordRatings(priors);
}

/** Hearts or un-hearts several tracks in one write and one undo entry. */
export async function heartMany(ids: number[], on: boolean): Promise<void> {
  const rateable = rateableIds(ids);
  if (rateable.length === 1) return heartOne(rateable[0], on);
  const priors = await write(rateable, (t, now) => withHeart(t, on, now), (sent) => setTrackFavourite(sent, on), (t) => (t.favourite ?? false) === on);
  if (priors) useOrganizeStore.getState().recordRatings(priors);
}
