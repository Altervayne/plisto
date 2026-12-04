// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { dotMatrixSize } from "./dotCover";

describe("dotMatrixSize", () => {
  it("gives the corner tile about 6 CSS px a dot", () => {
    expect(dotMatrixSize(96)).toBe(16);
    expect(dotMatrixSize(72)).toBe(12);
    expect(dotMatrixSize(104)).toBe(17);
  });

  it("holds a tiny tile at 10 dots and a huge one at 40", () => {
    expect(dotMatrixSize(30)).toBe(10);
    expect(dotMatrixSize(0)).toBe(10);
    expect(dotMatrixSize(1000)).toBe(40);
  });
});
