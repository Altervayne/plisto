// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, tileOf, withTileMode } from "./labScene";

describe("LAB_LAYOUTS", () => {
  it("has a layout for every id", () => {
    for (const id of LAB_LAYOUT_IDS) expect(LAB_LAYOUTS[id].id).toBe(id);
  });

  it("treats every layout but the Player as an ambient stage", () => {
    expect(isAmbientLayout("player")).toBe(false);
    expect(isAmbientLayout("player-corner")).toBe(false);
    expect(isAmbientLayout("ambient")).toBe(true);
    expect(isAmbientLayout("ambient-side")).toBe(true);
  });

  it("puts the Player's corner tile above its anchor, the anchor in the hero column", () => {
    const { cover, tile, mask, place, coverShown } = LAB_LAYOUTS["player-corner"];
    expect(place).toBe("corner");
    expect(coverShown).toBe(false);
    expect(tileOf("player-corner").rect).toEqual(tile);
    if (!tile || !mask) throw new Error("player-corner has a tile and a mask");
    expect(tile[1] + tile[3]).toBeLessThan(cover[1]);
    expect(cover[0]).toBeGreaterThanOrEqual(mask[0]);
    expect(cover[0] + cover[2]).toBeLessThanOrEqual(mask[0] + mask[2]);
  });

  it("puts the cover left of the words and both above the seek bar in the side layout", () => {
    const { cover, hush, floor, width, height } = LAB_LAYOUTS["ambient-side"];
    const [cx, cy, cw, ch] = cover;
    const [hx, hy, hw, hh] = hush[0];
    expect(cx + cw).toBeLessThan(hx);
    expect(hx + hw).toBeLessThanOrEqual(width);
    expect(Math.max(cy + ch, hy + hh)).toBeLessThan(floor ?? height);
  });

  it("reports the art as shown only for a kind that leaves it be", () => {
    const side = LAB_LAYOUTS["ambient-side"];
    expect(withTileMode(side, "show").coverShown).toBe(true);
    expect(withTileMode(side, "drawn").coverShown).toBe(false);
    expect(withTileMode(side, "none").coverShown).toBe(false);
    expect(withTileMode(LAB_LAYOUTS["player-corner"], "show").coverShown).toBe(false);
  });
});
