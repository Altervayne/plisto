// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { starWriteIds, distinctStars, favouriteMode, mixedStars, nextFavourite, ratingTargets } from "./targets";

describe("ratingTargets", () => {
  it("is the selection when the focused track is in it", () => {
    expect(ratingTargets(2, new Set([1, 2, 3]))).toEqual([1, 2, 3]);
  });

  it("is the focused track alone when it is outside the selection", () => {
    expect(ratingTargets(9, new Set([1, 2]))).toEqual([9]);
  });

  it("is the focused track alone with no selection", () => {
    expect(ratingTargets(9, new Set())).toEqual([9]);
  });

  it("is empty with no focus", () => {
    expect(ratingTargets(null, new Set([1]))).toEqual([]);
  });
});

describe("nextFavourite", () => {
  it("hearts all when any is not hearted", () => {
    expect(nextFavourite([{ favourite: true }, { favourite: false }])).toBe(true);
    expect(nextFavourite([{}, { favourite: true }])).toBe(true);
  });

  it("un-hearts only when all are hearted", () => {
    expect(nextFavourite([{ favourite: true }, { favourite: true }])).toBe(false);
  });
});

describe("mixedStars", () => {
  it("is the shared resolved stars", () => {
    expect(mixedStars([{ stars: 3 }, { stars: null, raw_rating: 3 }])).toBe(3);
  });

  it("is mixed when resolved stars differ", () => {
    expect(mixedStars([{ stars: 3 }, { stars: 4 }])).toBe("mixed");
    expect(mixedStars([{ stars: null, raw_rating: null }, { stars: 1 }])).toBe("mixed");
  });

  it("is null for no tracks", () => {
    expect(mixedStars([])).toBeNull();
  });
});

describe("favouriteMode", () => {
  it("reads as a plain favourite when nothing is hearted", () => {
    expect(favouriteMode([{ favourite: false }, { favourite: undefined }])).toBe("favourite");
  });

  it("reads as favourite all over a mixed selection", () => {
    expect(favouriteMode([{ favourite: true }, { favourite: false }])).toBe("favouriteAll");
  });

  it("reads as removal only when every track is hearted", () => {
    expect(favouriteMode([{ favourite: true }, { favourite: true }])).toBe("remove");
  });
});

describe("distinctStars", () => {
  it("lists each resolved value once, most stars first and unrated last", () => {
    expect(distinctStars([{ stars: 2 }, { stars: null, raw_rating: null }, { stars: 4 }, { stars: 2 }])).toEqual([4, 2, 0]);
  });
});

describe("starWriteIds", () => {
  it("decides per track: a file 4 is replaced by a user 4, a user 4 is kept", () => {
    const tracks = [
      { id: 1, stars: 4 },
      { id: 2, stars: null, raw_rating: 4 },
      { id: 3, stars: 2 },
    ];
    expect(starWriteIds(tracks, 4)).toEqual([2, 3]);
  });

  it("writes nothing when every track already holds that user rating", () => {
    expect(starWriteIds([{ id: 1, stars: 4 }, { id: 2, stars: 4 }], 4)).toEqual([]);
  });
});
