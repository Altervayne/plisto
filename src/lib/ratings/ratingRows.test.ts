// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { canRate, changedPriors, rowOnSide, withHeart, withStars } from "./ratingRows";

// -- Type Imports --
import type { RatingPrior, RatingRow, TrackRow } from "../../types";

const track = (over: Partial<TrackRow> = {}) => ({ id: 1, missing_at: null, ...over }) as TrackRow;
const row = (over: Partial<RatingRow> = {}): RatingRow => ({
  track_id: 1,
  stars: null,
  favourite: false,
  favourite_at: null,
  updated_at: 5,
  ...over,
});

describe("rating rows", () => {
  it("rates only present library tracks", () => {
    expect(canRate(track())).toBe(true);
    expect(canRate(track({ missing_at: 3 }))).toBe(false);
    expect(canRate(track({ id: -2 }))).toBe(false);
  });

  it("stamps a heart and clears the stamp on un-heart, keeping the stars", () => {
    expect(withHeart(track({ stars: 4 }), true, 9)).toMatchObject({ stars: 4, favourite: true, favourite_at: 9 });
    expect(withHeart(track({ favourite: true, favourite_at: 2 }), false, 9)).toMatchObject({
      favourite: false,
      favourite_at: null,
    });
  });

  it("keeps the heart when stars are set", () => {
    expect(withStars(track({ favourite: true, favourite_at: 2 }), 0, 9)).toMatchObject({
      stars: 0,
      favourite: true,
      favourite_at: 2,
    });
  });

  it("takes only the prior's own field from a side", () => {
    const prior: RatingPrior = {
      track_id: 1,
      field: "stars",
      prior: row({ stars: 2 }),
      after: row({ stars: 5 }),
    };
    const t = track({ stars: 5, favourite: true, favourite_at: 7 });
    expect(rowOnSide(t, prior, false, 9)).toMatchObject({ stars: 2, favourite: true, favourite_at: 7 });
    expect(rowOnSide(t, prior, true, 9)).toMatchObject({ stars: 5, favourite: true });
  });

  it("reads a missing prior row as no stars and no heart", () => {
    const prior: RatingPrior = {
      track_id: 1,
      field: "favourite",
      prior: null,
      after: row({ favourite: true, favourite_at: 3 }),
    };
    expect(rowOnSide(track({ favourite: true, favourite_at: 3, stars: 2 }), prior, false, 9)).toMatchObject({
      stars: 2,
      favourite: false,
      favourite_at: null,
    });
  });

  it("drops no-op priors", () => {
    const noop: RatingPrior = { track_id: 1, field: "stars", prior: row({ stars: 3 }), after: row({ stars: 3 }) };
    const real: RatingPrior = { track_id: 2, field: "stars", prior: null, after: row({ track_id: 2, stars: 0 }) };
    expect(changedPriors([noop, real])).toEqual([real]);
  });
});
