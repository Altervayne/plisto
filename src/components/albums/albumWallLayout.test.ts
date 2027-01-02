import { describe, expect, it } from "vitest";

import { anchorCard, withActiveRow } from "./albumWallLayout";

describe("withActiveRow", () => {
  it("keeps the window as it is when the active row is inside", () => {
    expect(withActiveRow([3, 4, 5], 4)).toEqual([3, 4, 5]);
  });

  it("adds an active row above or below the window in order", () => {
    expect(withActiveRow([10, 11], 2)).toEqual([2, 10, 11]);
    expect(withActiveRow([1, 2], 9)).toEqual([1, 2, 9]);
  });
});

describe("anchorCard", () => {
  const rows = [0, 1, 2, 3].map((index) => ({ index, start: index * 250, end: index * 250 + 250 }));

  it("holds the active card while its row is in view", () => {
    expect(anchorCard(rows, 300, 800, 9, 4)).toEqual({ index: 9, offset: 200 });
  });

  it("holds the first card in view when the active one is out of it", () => {
    expect(anchorCard(rows, 300, 800, 0, 4)).toEqual({ index: 4, offset: -50 });
  });

  it("holds nothing when no row is in view", () => {
    expect(anchorCard(rows, 2000, 2500, 0, 4)).toBeNull();
  });
});
