// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { parseSeen, tellsStory, withSeen } from "./storySeen";

describe("storySeen", () => {
  it("tells a year's story the first time it is entered, and not after", () => {
    expect(tellsStory([], 2026)).toBe(true);
    const seen = withSeen([], 2026) ?? [];
    expect(tellsStory(seen, 2026)).toBe(false);
    expect(tellsStory(seen, 2027)).toBe(true);
  });

  it("adds a year once, in order", () => {
    expect(withSeen([2027], 2026)).toEqual([2026, 2027]);
    expect(withSeen([2026], 2026)).toBeNull();
  });

  it("reads anything malformed as none seen", () => {
    expect(parseSeen(undefined)).toEqual([]);
    expect(parseSeen("not json")).toEqual([]);
    expect(parseSeen('{"2026":true}')).toEqual([]);
    expect(parseSeen('[2026, "x", 2027.5, 2027]')).toEqual([2026, 2027]);
  });
});
