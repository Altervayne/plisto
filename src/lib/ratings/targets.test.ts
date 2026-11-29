// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { mixedStars, nextFavourite, ratingTargets } from "./targets";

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
