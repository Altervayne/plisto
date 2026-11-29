// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { starKeyTarget, tabStar } from "./starKeys";

describe("starKeyTarget", () => {
  it("steps with the arrows and stops at the ends", () => {
    expect(starKeyTarget("ArrowRight", 2)).toBe(3);
    expect(starKeyTarget("ArrowLeft", 2)).toBe(1);
    expect(starKeyTarget("ArrowLeft", 1)).toBe(1);
    expect(starKeyTarget("ArrowRight", 5)).toBe(5);
  });

  it("mirrors the arrows in right-to-left text", () => {
    expect(starKeyTarget("ArrowRight", 3, true)).toBe(2);
    expect(starKeyTarget("ArrowLeft", 3, true)).toBe(4);
  });

  it("jumps to the ends with Home and End", () => {
    expect(starKeyTarget("Home", 4)).toBe(1);
    expect(starKeyTarget("End", 2)).toBe(5);
  });

  it("leaves other keys alone", () => {
    expect(starKeyTarget("Enter", 2)).toBeNull();
    expect(starKeyTarget("3", 2)).toBeNull();
  });
});

describe("tabStar", () => {
  it("puts the tab stop on the current star, or the first when unrated", () => {
    expect(tabStar(4)).toBe(4);
    expect(tabStar(0)).toBe(1);
  });
});
