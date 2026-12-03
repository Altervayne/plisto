// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { drawnLayout, fitItems } from "./itemFit";

// -- Type Imports --
import type { BoxSize, LayoutKind } from "../boxCatalog";

// The body a box gets at a 1,440 px window: four 267 px columns and 190 px rows, 22 px apart, inside the
// card's 16 px padding and under its 27 px head.
function body(size: BoxSize) {
  const cols = +size[0];
  const rows = +size[2];
  return {
    width: cols * 267 + (cols - 1) * 22 - 32,
    height: rows * 190 + (rows - 1) * 22 - 32 - 27,
  };
}

const fit = (layout: LayoutKind, size: BoxSize, total = 40, scroll = false) =>
  fitItems(layout, body(size), size, total, scroll);

describe("item fit at a 1,440 px window", () => {
  it.each([
    ["feature", "2x2", true, "strip", 5],
    ["cards", "3x1", false, "strip", 8],
    ["list", "2x1", false, "list", 2],
    ["list", "2x2", false, "list", 6],
    ["list", "2x3", false, "list", 11],
  ] as const)("%s at %s", (layout, size, lead, shape, count) => {
    const result = fit(layout, size);
    expect(result.lead).toBe(lead);
    expect(result.shape).toBe(shape);
    expect(result.count).toBe(count);
  });

  it("draws the strip with no lead for Feature at one row", () => {
    expect(fit("feature", "2x1")).toMatchObject({ lead: false, shape: "strip", count: 5 });
  });

  it("leads only with two items or more", () => {
    expect(fit("feature", "2x2", 1)).toMatchObject({ lead: false, count: 1 });
    expect(fit("feature", "2x2", 2)).toMatchObject({ lead: true, count: 1 });
  });

  it("draws one row of capped large cards above one row", () => {
    expect(fit("cards", "3x2")).toMatchObject({ shape: "cards", cardSize: 240, count: 3 });
  });

  it("adds the album column to a list three columns wide", () => {
    expect(fit("list", "3x2").wide).toBe(true);
    expect(fit("list", "2x3").wide).toBe(false);
  });

  it("drops the album column when a narrow grid folds a wide list onto two columns", () => {
    const folded = { width: 2 * 340 + 22 - 32, height: 190 - 32 - 27 };
    expect(fitItems("list", folded, "3x2", 40).wide).toBe(false);
  });

  it("never counts more than the box holds", () => {
    expect(fit("list", "2x3", 4).count).toBe(4);
    expect(fit("cards", "3x1", 3).count).toBe(3);
  });

  it("takes every item when the box scrolls", () => {
    expect(fit("cards", "3x1", 40, true).count).toBe(40);
    expect(fit("feature", "2x2", 40, true)).toMatchObject({ lead: true, count: 39 });
    expect(fit("list", "2x1", 40, true).count).toBe(40);
  });
});

describe("the drawn layout", () => {
  it("is the saved one, else Feature", () => {
    expect(drawnLayout("recentlyPlayed", "list")).toBe("list");
    expect(drawnLayout("recentlyPlayed", undefined)).toBe("feature");
  });

  it("keeps Favourites on its own look until a layout is picked", () => {
    expect(drawnLayout("favourites", undefined)).toBeNull();
    expect(drawnLayout("favourites", "cards")).toBe("cards");
  });
});
