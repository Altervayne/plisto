// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { starClick } from "./starClick";

describe("starClick", () => {
  it("keeps the user's current star instead of clearing it", () => {
    expect(starClick({ stars: 4, fromFile: false }, 4)).toBeNull();
  });

  it("sets any other star", () => {
    expect(starClick({ stars: 4, fromFile: false }, 2)).toBe(2);
    expect(starClick({ stars: 0, fromFile: false }, 5)).toBe(5);
  });

  it("replaces a file rating with the user's own at the same count", () => {
    expect(starClick({ stars: 3, fromFile: true }, 3)).toBe(3);
  });
});
