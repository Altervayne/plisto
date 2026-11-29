/*
 * Builds the rating row a track holds after a write, for the optimistic patch that runs before the
 * backend answers. Rows mirror the backend's: a heart stamps its time, an un-heart clears it.
 */

// -- Type Imports --
import type { RatingPrior, RatingRow, TrackRow } from "../../types";

/** True for a track a rating can be written to: a present library track. The backend skips the rest. */
export function canRate(track: Pick<TrackRow, "id" | "missing_at">): boolean {
  return track.id > 0 && track.missing_at == null;
}

/** The rating row a track holds now; a track with none reads as no stars and no heart. */
export function ratingRowOf(track: TrackRow, now: number): RatingRow {
  return {
    track_id: track.id,
    stars: track.stars ?? null,
    favourite: track.favourite ?? false,
    favourite_at: track.favourite_at ?? null,
    updated_at: now,
  };
}

/** The row after the user sets stars (0 clears). */
export function withStars(track: TrackRow, stars: number, now: number): RatingRow {
  return { ...ratingRowOf(track, now), stars };
}

/** The row after the user hearts or un-hearts. A track already hearted keeps its stamp. */
export function withHeart(track: TrackRow, on: boolean, now: number): RatingRow {
  const base = ratingRowOf(track, now);
  if (on && base.favourite) return base;
  return { ...base, favourite: on, favourite_at: on ? now : null };
}

/**
 * The row a track holds once one side of a prior is in place: `applied` is the write's own result,
 * otherwise the row before it. Only the prior's field is taken, the track's other field stays.
 */
export function rowOnSide(track: TrackRow, prior: RatingPrior, applied: boolean, now: number): RatingRow {
  const side = applied ? prior.after : prior.prior;
  const base = ratingRowOf(track, now);
  return prior.field === "stars"
    ? { ...base, stars: side?.stars ?? null }
    : { ...base, favourite: side?.favourite ?? false, favourite_at: side?.favourite_at ?? null };
}

/** The priors whose write changed something; a no-op the backend still listed is dropped. */
export function changedPriors(priors: RatingPrior[]): RatingPrior[] {
  return priors.filter((p) =>
    p.field === "stars"
      ? (p.prior?.stars ?? null) !== p.after.stars
      : (p.prior?.favourite ?? false) !== p.after.favourite,
  );
}
