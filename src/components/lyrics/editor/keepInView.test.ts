// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { nearestScrollTop } from "./keepInView";

describe("nearestScrollTop", () => {
  it("leaves a visible item where it is", () => {
    expect(nearestScrollTop(100, 300, 150, 30)).toBe(100);
  });

  it("brings an item above the view to the top edge", () => {
    expect(nearestScrollTop(100, 300, 40, 30)).toBe(40);
  });

  it("brings an item below the view to the bottom edge", () => {
    expect(nearestScrollTop(100, 300, 420, 30)).toBe(150);
  });

  it("shows the top of an item taller than the view", () => {
    expect(nearestScrollTop(0, 300, 500, 400)).toBe(500);
  });
});
