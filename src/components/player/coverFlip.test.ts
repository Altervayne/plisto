// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { flipFrom } from "./coverFlip";

const box = (left: number, top: number, width: number, height = width) => ({ left, top, width, height });

describe("flipFrom", () => {
  it("is null when nothing moved", () => {
    expect(flipFrom(box(10, 20, 300), box(10, 20, 300), { scale: true })).toBeNull();
    expect(flipFrom(box(10, 20, 300), box(10, 20, 300), { scale: false })).toBeNull();
  });

  it("translates from the new box back to the old one", () => {
    expect(flipFrom(box(200, 140, 120, 30), box(24, 18, 120, 30), { scale: false })).toEqual({
      dx: 176,
      dy: 122,
      s: 1,
    });
  });

  it("never scales text, whatever the sizes", () => {
    expect(flipFrom(box(0, 0, 300, 40), box(50, 0, 150, 20), { scale: false })?.s).toBe(1);
  });

  it("scales the cover by the width ratio", () => {
    expect(flipFrom(box(100, 80, 320), box(24, 18, 96), { scale: true })).toEqual({
      dx: 76,
      dy: 62,
      s: 320 / 96,
    });
  });

  it("is null for an empty box on either side", () => {
    expect(flipFrom(box(0, 0, 0), box(10, 10, 96), { scale: true })).toBeNull();
    expect(flipFrom(box(10, 10, 96), box(0, 0, 0, 20), { scale: true })).toBeNull();
  });
});
