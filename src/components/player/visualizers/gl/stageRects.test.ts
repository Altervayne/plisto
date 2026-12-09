// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { stageRects } from "./stageRects";
import { fitGeometry } from "./renderer";
import { LAB_LAYOUTS, type LabLayoutId } from "../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "./kit";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

// The lab layout through the renderer's fit and back, at a pixel ratio.
function rectsOf(id: LabLayoutId, dpr = 1) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width * dpr, h: layout.height * dpr, dpr };
  const geo = blank();
  fitGeometry(geo, layout, size.h, dpr);
  return { layout, rects: stageRects(geo, size) };
}

describe("stageRects", () => {
  it("returns the layout's own CSS rects, flipped back from GL, at any pixel ratio", () => {
    for (const dpr of [1, 1.5, 2]) {
      for (const id of ["player", "player-corner", "ambient", "ambient-side", "ambient-anchor"] as const) {
        const { layout, rects } = rectsOf(id, dpr);
        expect(rects.width).toBe(layout.width);
        expect(rects.height).toBe(layout.height);
        expect(rects.cover).toEqual(layout.cover);
        expect(rects.radius).toBe(layout.radius);
        expect(rects.tile).toEqual(layout.tile);
        expect(rects.hush).toEqual(layout.hush);
        expect(rects.controls).toEqual(layout.controls);
        expect(rects.place).toBe(layout.place);
        expect(rects.coverShown).toBe(layout.coverShown);
      }
    }
  });

  it("keeps the Player's subject inside the hero and above the transport", () => {
    const { rects } = rectsOf("player");
    // Mask [160, 40, 680, 480] on a 1000 x 680 stage, floor at 600.
    expect(rects.keepOut).toEqual(
      expect.arrayContaining([
        [0, 0, 160, 680],
        [840, 0, 160, 680],
        [160, 0, 680, 40],
        [160, 520, 680, 160],
        [0, 600, 1000, 80],
      ]),
    );
  });

  it("keeps an ambient stage clear of the band below the floor and the controls, with no hero strips", () => {
    for (const [id, floor] of [["ambient", [0, 730, 1280, 70]], ["ambient-side", [0, 657, 1280, 143]]] as const) {
      const { layout, rects } = rectsOf(id);
      expect(rects.keepOut).toEqual([floor, layout.cover, ...layout.controls.map((c) => c.rect)]);
    }
  });

  it("makes every control group a keep-out, faded or not, and keeps its role and fade", () => {
    const geo = blank();
    geo.coverShown = false;
    // GL rects on a 400 px tall backing at pixel ratio 2: the seek bar 40 px above the foot, the glance faded.
    geo.controls = [
      { role: "seek", rect: [100, 80, 400, 20], shown: true },
      { role: "upNext", rect: [20, 20, 160, 40], shown: false },
    ];
    const rects = stageRects(geo, { w: 600, h: 400, dpr: 2 });
    expect(rects.controls).toEqual([
      { role: "seek", rect: [50, 150, 200, 10], shown: true },
      { role: "upNext", rect: [10, 170, 80, 20], shown: false },
    ]);
    expect(rects.keepOut).toEqual([
      [50, 150, 200, 10],
      [10, 170, 80, 20],
    ]);
  });

  it("makes the cover a keep-out only while it is shown", () => {
    for (const id of ["player", "ambient", "ambient-side", "ambient-corner"] as const) {
      const { layout, rects } = rectsOf(id);
      expect(rects.keepOut).toContainEqual(layout.cover);
    }
    for (const id of ["player-corner", "ambient-anchor"] as const) {
      const { layout, rects } = rectsOf(id);
      expect(rects.keepOut).not.toContainEqual(layout.cover);
    }
  });

  it("keeps clear of the tile, with a margin, only in the corner place", () => {
    for (const id of ["player-corner", "ambient-anchor"] as const) {
      const { layout, rects } = rectsOf(id);
      const tile = layout.tile;
      if (!tile) throw new Error(`${id} has a tile`);
      const around = rects.keepOut.find((r) => r[0] < tile[0] && r[1] < tile[1] && r[0] + r[2] > tile[0] + tile[2] && r[1] + r[3] > tile[1] + tile[3]);
      expect(around).toBeDefined();
      // The title block beside the tile stays text to wash behind, not a keep-out.
      for (const h of layout.hush) expect(rects.keepOut).not.toContainEqual(h);
    }
    // Centered, the tile is the cover, kept out once and with no margin.
    const { layout, rects } = rectsOf("ambient-corner");
    expect(rects.keepOut).toEqual([[0, 657, 1280, 143], layout.cover, ...layout.controls.map((c) => c.rect)]);
  });

  it("lists no keep-out for a bare stage", () => {
    const geo = blank();
    geo.coverShown = false;
    expect(stageRects(geo, { w: 800, h: 600, dpr: 1 }).keepOut).toEqual([]);
  });
});
