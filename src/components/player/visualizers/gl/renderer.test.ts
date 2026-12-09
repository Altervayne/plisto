// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { fitGeometry, type Layout } from "./renderer";

// -- Type Imports --
import type { Geometry } from "./kit";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

describe("fitGeometry", () => {
  it("puts the anchor in kit.geo.cover and the controls in GL pixels, and carries that no tile is shown", () => {
    const layout: Layout = {
      width: 1280,
      height: 800,
      cover: [440, 125, 400, 400],
      radius: 20,
      coverShown: false,
      place: "corner",
      tile: [48, 45, 104, 104],
      mask: null,
      floor: 657,
      hush: [[170, 45, 300, 104]],
      controls: [{ role: "seek", rect: [490, 657, 300, 35], shown: false }],
    };
    const geo = blank();
    fitGeometry(geo, layout, 1600, 2);
    expect(geo.cover).toEqual([880, 1600 - 525 * 2, 800, 800]);
    expect(geo.radius).toBe(40);
    expect(geo.coverShown).toBe(false);
    expect(geo.floor).toBe(1600 - 657 * 2);
    expect(geo.hush).toEqual([[340, 1600 - 149 * 2, 600, 208]]);
    expect(geo.controls).toEqual([{ role: "seek", rect: [980, 1600 - 692 * 2, 600, 70], shown: false }]);
  });

  it("flips the tile like the cover and passes the place through", () => {
    const geo = blank();
    fitGeometry(geo, { width: 1280, height: 800, cover: [440, 125, 400, 400], radius: 20, coverShown: false, place: "corner", tile: [48, 45, 104, 104], mask: null, floor: null, hush: [], controls: [] }, 1600, 2);
    expect(geo.tile).toEqual([96, 1600 - 149 * 2, 208, 208]);
    expect(geo.place).toBe("corner");
  });

  it("keeps an absent tile absent", () => {
    const geo = blank();
    geo.tile = [1, 1, 1, 1];
    fitGeometry(geo, { width: 10, height: 10, cover: [1, 1, 2, 2], radius: 0, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] }, 10, 1);
    expect(geo.tile).toBeNull();
    expect(geo.place).toBe("center");
  });

  it("writes into the same geometry object, which the kit's uniforms read", () => {
    const geo = blank();
    const before = geo;
    fitGeometry(geo, { width: 10, height: 10, cover: [1, 1, 2, 2], radius: 0, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] }, 10, 1);
    expect(geo).toBe(before);
    expect(geo.coverShown).toBe(true);
  });
});
