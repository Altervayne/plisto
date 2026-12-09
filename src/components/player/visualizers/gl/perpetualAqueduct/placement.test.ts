// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createRnd } from "./iso";
import { edgeMargin, fitWith, keepsOf, placeStructure, placed, unionOf, TERRACE_KEEP } from "./placement";
import { buildStructure } from "./structure";
import { fitGeometry } from "../renderer";
import { stageRects } from "../stageRects";
import { LAB_LAYOUTS, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Bounds } from "./iso";
import type { Geometry } from "../kit";

// Node has no Path2D; the footprint the fit reads is plain numbers, so a path that records nothing will do.
const g = globalThis as { Path2D?: unknown };
g.Path2D ??= class {
  moveTo() {}
  lineTo() {}
  closePath() {}
  rect() {}
};

const st = buildStructure(createRnd(1234567));
const LAYOUTS: LabLayoutId[] = ["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"];

function rectsOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = {
    cover: [0, 0, 1, 1],
    radius: 16,
    coverShown: true,
    place: "center",
    tile: null,
    mask: null,
    floor: null,
    hush: [],
    controls: [],
  };
  fitGeometry(geo, layout, size.h, 1);
  return stageRects(geo, size);
}

/** How far a box stands off a rect: negative when they overlap. */
const gap = (b: Bounds, r: [number, number, number, number]) =>
  Math.max(r[0] - b[2], b[0] - r[0] - r[2], r[1] - b[3], b[1] - r[1] - r[3]);

describe("placeStructure", () => {
  for (const id of LAYOUTS) {
    describe(id, () => {
      const rects = rectsOf(id);
      const fit = placeStructure(rects, st.RECTS, st.TRECTS);
      const feet = fit.terrace ? st.RECTS.concat(st.TRECTS) : st.RECTS;
      const boxes = feet.map((b) => placed(b, fit));

      it("clears every block of words and every keep-out by its padding", () => {
        const keeps = keepsOf(rects);
        expect(keeps.length).toBeGreaterThan(0);
        for (const b of boxes) for (const k of keeps) expect(gap(b, k.rect)).toBeGreaterThanOrEqual(k.pad - 1e-6);
      });

      it("stays inside the stage by the edge margin", () => {
        const m = edgeMargin(rects.width, rects.height);
        for (const b of boxes) {
          expect(b[0]).toBeGreaterThanOrEqual(m - 1e-6);
          expect(b[1]).toBeGreaterThanOrEqual(m - 1e-6);
          expect(b[2]).toBeLessThanOrEqual(rects.width - m + 1e-6);
          expect(b[3]).toBeLessThanOrEqual(rects.height - m + 1e-6);
        }
      });

      it("keeps the garden only where it costs under 6% of the scale", () => {
        const W = rects.width;
        const H = rects.height;
        const m = edgeMargin(W, H);
        const ko = keepsOf(rects).map(({ rect: r, pad }): Bounds => [r[0] - pad, r[1] - pad, r[0] + r[2] + pad, r[1] + r[3] + pad]);
        const corner = rects.place === "corner" && rects.tile;
        const away = corner && rects.tile ? rects.tile[0] + rects.tile[2] / 2 : null;
        const pull = corner ? rects.cover[0] + rects.cover[2] / 2 : null;
        const hb = unionOf(st.RECTS);
        const plain = fitWith(st.RECTS, hb, ko, W, H, m, away, pull);
        const withT = fitWith(st.RECTS.concat(st.TRECTS), unionOf(st.TRECTS, hb), ko, W, H, m, away, pull);
        expect(plain).not.toBeNull();
        if (!plain) return;
        if (fit.terrace) expect(fit.U).toBeGreaterThanOrEqual(plain.U * TERRACE_KEEP);
        else {
          expect(fit.U).toBe(plain.U);
          if (withT) expect(withT.U).toBeLessThan(plain.U * TERRACE_KEEP);
        }
      });
    });
  }

  it("keeps the corner tile clear in the Player's corner place", () => {
    const rects = rectsOf("player-corner");
    expect(rects.tile).not.toBeNull();
    const fit = placeStructure(rects, st.RECTS, st.TRECTS);
    const feet = fit.terrace ? st.RECTS.concat(st.TRECTS) : st.RECTS;
    for (const b of feet) expect(gap(placed(b, fit), rects.tile ?? [0, 0, 0, 0])).toBeGreaterThan(12);
  });
});
