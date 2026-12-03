// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { previewScale } from "./previewScale";
import { BOX_CATALOG, SIZE_SPAN } from "../boxCatalog";
import { GAP, ROW_H, gridColumns } from "../bentoGrid";

// -- Type Imports --
import type { BoxType } from "../boxCatalog";

// The Home content width at a window width: the 256 px sidebar, then the region's and the bento body's
// 20 + 30 px side paddings.
const homeWidth = (window: number) => window - 256 - 50 - 50;

// The stage's inset area in the sheet at its full 860 px width: the 610 px preview pane less its side
// padding and the stage inset, by the pane's height less the head, line and foot.
const STAGE = { width: 542, height: 320 };

const TYPES = Object.keys(BOX_CATALOG) as BoxType[];

describe("previewScale", () => {
  for (const window of [1280, 1440]) {
    const { cellWidth } = gridColumns(homeWidth(window));

    it(`fits every box type whole on a ${window} px window`, () => {
      for (const type of TYPES) {
        const { size } = BOX_CATALOG[type];
        const fit = previewScale(size, cellWidth, STAGE);
        const { cols, rows } = SIZE_SPAN[size];
        // Drawn at its Home footprint, so the box lays out exactly as it does on Home.
        expect(fit.width).toBeCloseTo(cols * cellWidth + (cols - 1) * GAP);
        expect(fit.height).toBe(rows * ROW_H + (rows - 1) * GAP);
        expect(fit.scale).toBeGreaterThan(0);
        expect(fit.scale).toBeLessThanOrEqual(1);
        expect(fit.width * fit.scale).toBeLessThanOrEqual(STAGE.width);
        expect(fit.height * fit.scale).toBeLessThanOrEqual(STAGE.height);
        expect(fit.fitWidth).toBeLessThanOrEqual(STAGE.width);
        expect(fit.fitHeight).toBeLessThanOrEqual(STAGE.height);
      }
    });

    it(`draws Play next whole, its full row height in the stage, on a ${window} px window`, () => {
      const fit = previewScale(BOX_CATALOG.playNext.size, cellWidth, STAGE);
      expect(fit.height).toBe(ROW_H);
      expect(fit.height * fit.scale).toBeLessThanOrEqual(STAGE.height);
      expect(fit.width * fit.scale).toBeLessThanOrEqual(STAGE.width);
    });
  }

  it("never scales a box up past its Home size", () => {
    expect(previewScale("1x1", 200, { width: 2000, height: 2000 }).scale).toBe(1);
  });

  it("keeps the box's proportions when it scales down", () => {
    const fit = previewScale("2x2", 300, { width: 300, height: 1000 });
    expect(fit.scale).toBeCloseTo(300 / fit.width);
    expect(fit.fitWidth / fit.fitHeight).toBeCloseTo(fit.width / fit.height, 1);
  });

  it("draws nothing into an unmeasured area", () => {
    expect(previewScale("2x1", 250, { width: 0, height: 0 }).scale).toBe(0);
  });
});
