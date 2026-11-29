// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { resolveRating } from "./resolveRating";

describe("resolveRating", () => {
  it.each([
    // user stars, file stars, resolved stars, from file
    [null, null, 0, false],
    [null, 0, 0, false],
    [null, 4, 4, true],
    [0, 4, 0, false],
    [3, 4, 3, false],
    [3, null, 3, false],
    [5, 0, 5, false],
  ])("user %s over file %s shows %s stars", (stars, raw, shown, fromFile) => {
    expect(resolveRating({ stars, raw_rating: raw })).toEqual({ stars: shown, fromFile });
  });

  it("reads a row without the rating fields as unrated", () => {
    expect(resolveRating({})).toEqual({ stars: 0, fromFile: false });
  });
});
