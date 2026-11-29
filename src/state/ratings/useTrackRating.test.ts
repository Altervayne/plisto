// -- Test Imports --
import { beforeEach, describe, expect, it } from "vitest";

// -- Unit Imports --
import { selectPackedRating, unpackRating } from "./useTrackRating";
import { useAppStore } from "../store";

// -- Type Imports --
import type { RatingRow, TrackRow } from "../../types";

const track = (id: number, over: Partial<TrackRow> = {}) =>
  ({ id, missing_at: null, genre_ids: [], ...over }) as TrackRow;
const rrow = (id: number, stars: number): RatingRow => ({
  track_id: id,
  stars,
  favourite: false,
  favourite_at: null,
  updated_at: 1,
});

const read = (id: number) => selectPackedRating(id)(useAppStore.getState());

beforeEach(() => {
  useAppStore.setState({ tracks: [track(1), track(2, { raw_rating: 3 })] });
});

describe("selectPackedRating", () => {
  it("reads the resolved rating of its own track as a primitive", () => {
    expect(unpackRating(read(1))).toEqual({ stars: 0, fromFile: false, favourite: false });
    expect(unpackRating(read(2))).toEqual({ stars: 3, fromFile: true, favourite: false });
    expect(typeof read(1)).toBe("number");
  });

  // Zustand re-renders a subscriber only when its selector's result changes under Object.is.
  it("leaves another track's selection unchanged when one track is rated", () => {
    const [before1, before2] = [read(1), read(2)];
    useAppStore.getState().patchTrackRatings([rrow(1, 5)]);
    expect(read(1)).not.toBe(before1);
    expect(Object.is(read(2), before2)).toBe(true);
  });

  it("reads an unloaded id as unrated", () => {
    expect(unpackRating(read(99))).toEqual({ stars: 0, fromFile: false, favourite: false });
  });
});
