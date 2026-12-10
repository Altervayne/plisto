// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { glowColors } from "./inviteGlow";

const palettes = new Map<number, [number, number, number][] | null>([
  [1, [[10, 20, 30]]],
  [2, [[40, 50, 60]]],
  [3, null],
  [4, [[70, 80, 90]]],
  [5, [[1, 2, 3]]],
]);

describe("glowColors", () => {
  it("leads with the busiest month's album and takes each album once", () => {
    const months = [
      { plays: 5, albumId: 2 },
      { plays: 9, albumId: 1 },
      { plays: 7, albumId: 1 },
      { plays: 3, albumId: 4 },
    ];
    expect(glowColors(months, palettes)).toEqual(["rgb(10, 20, 30)", "rgb(40, 50, 60)", "rgb(70, 80, 90)"]);
  });

  it("skips albums with no palette and stops at three", () => {
    const months = [
      { plays: 9, albumId: 3 },
      { plays: 8, albumId: 1 },
      { plays: 7, albumId: 2 },
      { plays: 6, albumId: 4 },
      { plays: 5, albumId: 5 },
    ];
    expect(glowColors(months, palettes)).toHaveLength(3);
    expect(glowColors(months, palettes)[0]).toBe("rgb(10, 20, 30)");
  });

  it("gives nothing for a year with no albums", () => {
    expect(glowColors([{ plays: 0, albumId: null }], palettes)).toEqual([]);
  });
});
