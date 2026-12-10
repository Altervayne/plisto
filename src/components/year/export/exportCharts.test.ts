// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { IMAGE_SCALE, placeClock, placeDecades, placeLibrary, placeMonths } from "./exportCharts";
import type { Box, Placement } from "./exportCharts";

/** The One chart hero's box on a tall image, and a Grid tile's chart box on a square one. */
const HERO: Box = { x: 72, y: 236, w: 936, h: 560 };
const TILE: Box = { x: 102, y: 256, w: 394, h: 222 };

const px = (at: Placement, unit: number) => unit * at.scale;
const X = (at: Placement, unit: number) => at.x + px(at, unit);
const Y = (at: Placement, unit: number) => at.y + px(at, unit);

const inside = (box: Box, x: number, y: number) =>
  x >= box.x - 0.001 && x <= box.x + box.w + 0.001 && y >= box.y - 0.001 && y <= box.y + box.h + 0.001;

/*
 * The placements the image is held to, in image pixels, for the boxes above. Each chart drawn from the
 * story's geometry must land within a few pixels of them, so swapping the geometry never moves the image.
 */
const MONTH_CENTRES = [101.6, 181.3, 261.0, 340.7, 420.4, 500.1, 579.9, 659.6, 739.3, 819.0, 898.7, 978.4];
const MONTH_FLOOR = 751.8;
const MONTH_PEAK_TOP = 277.6;
const MONTH_LABEL_Y = 789.5;
const CLOCK = { cx: 540, cy: 516, ring: 112, peakTip: 224, topLabelY: 268.2 };
const TILE_DECADE_ROWS = [266.0, 310.4, 354.8, 399.2, 443.6];
const TILE_DECADE_BAR_H = 24.4;

describe("placeMonths", () => {
  const plays = [0, 0, 40, 80, 20, 0, 10, 10, 10, 10, 10, 10];
  const { layout, at } = placeMonths(plays, HERO);

  it("draws the story's bars at twice their size, filling the box", () => {
    expect(at).toEqual({ x: HERO.x, y: HERO.y, scale: IMAGE_SCALE });
    expect(layout.bars).toHaveLength(12);
    for (const bar of layout.bars) {
      expect(inside(HERO, X(at, bar.x), Y(at, bar.y))).toBe(true);
      expect(inside(HERO, X(at, bar.x + bar.w), Y(at, bar.y + bar.h))).toBe(true);
    }
  });

  it("keeps each bar's centre, the floor, the peak and the letters where the image puts them", () => {
    layout.bars.forEach((bar, i) => expect(Math.abs(X(at, bar.cx) - MONTH_CENTRES[i])).toBeLessThan(2));
    expect(Math.abs(Y(at, layout.bars[6].y + layout.bars[6].h) - MONTH_FLOOR)).toBeLessThan(12);
    expect(layout.bars.findIndex((b) => b.peak)).toBe(3);
    expect(Math.abs(Y(at, layout.bars[3].y) - MONTH_PEAK_TOP)).toBeLessThan(15);
    expect(Math.abs(Y(at, layout.labelY) - MONTH_LABEL_Y)).toBeLessThan(2);
  });

  it("keeps the heights in proportion to the plays and a stub for an empty month", () => {
    expect(layout.bars[3].h / layout.bars[2].h).toBeCloseTo(2, 5);
    expect(layout.bars[0].stub).toBe(true);
    expect(layout.bars[0].h).toBeLessThan(layout.bars[6].h);
  });
});

describe("placeClock", () => {
  const hours = Array.from({ length: 24 }, (_, h) => (h === 23 ? 50 : 5));
  const { layout, at } = placeClock(hours, HERO);

  it("centres the clock on the box, its segments standing on the same ring", () => {
    expect(X(at, layout.c)).toBeCloseTo(CLOCK.cx, 5);
    expect(Y(at, layout.c)).toBeCloseTo(CLOCK.cy, 5);
    const foot = layout.c - (layout.segments[0].y + layout.segments[0].h);
    expect(px(at, foot)).toBeCloseTo(CLOCK.ring, 5);
  });

  it("reaches the busiest hour's tip and the hour marks within a few pixels", () => {
    const hot = layout.segments.filter((s) => s.hot);
    expect(hot.map((s) => s.hour)).toEqual([23]);
    expect(Math.abs(px(at, layout.c - hot[0].y) - CLOCK.peakTip)).toBeLessThan(8);
    expect(Math.abs(Y(at, layout.labels[0].y) - CLOCK.topLabelY)).toBeLessThan(8);
    for (const label of layout.labels) expect(inside(HERO, X(at, label.x), Y(at, label.y))).toBe(true);
  });
});

describe("placeDecades", () => {
  const values = [46, 31, 9, 8, 6];

  it("keeps a tile's rows where the image puts them, shrunk to fit", () => {
    const { marks, at } = placeDecades(values, TILE);
    expect(at.scale).toBeLessThan(IMAGE_SCALE);
    marks.forEach((bar, i) => expect(Math.abs(Y(at, bar.y) - TILE_DECADE_ROWS[i])).toBeLessThan(4));
    expect(Math.abs(px(at, marks[0].h) - TILE_DECADE_BAR_H)).toBeLessThan(2);
  });

  it("leads with the first row, scales the rest to it and stays inside the box", () => {
    for (const box of [HERO, TILE]) {
      const { marks, at } = placeDecades(values, box);
      expect(marks[0].lead).toBe(true);
      expect(marks[1].w / marks[0].w).toBeCloseTo(31 / 46, 5);
      for (const bar of marks) {
        expect(inside(box, X(at, bar.x), Y(at, bar.y))).toBe(true);
        expect(inside(box, X(at, bar.valueX), Y(at, bar.y + bar.h))).toBe(true);
      }
    }
  });
});

describe("placeLibrary", () => {
  it("draws one square an album, the played ones lit, centred inside the box", () => {
    for (const box of [HERO, TILE]) {
      const { layout, at } = placeLibrary(212, 164, box);
      expect(layout.cells).toHaveLength(212);
      expect(layout.cells.filter((c) => c.lit)).toHaveLength(164);
      const last = layout.cells[layout.cells.length - 1];
      expect(inside(box, X(at, 0), Y(at, 0))).toBe(true);
      expect(inside(box, X(at, last.x + last.w), Y(at, last.y + last.h))).toBe(true);
      expect(X(at, 0) - box.x).toBeCloseTo(box.x + box.w - X(at, layout.width), 5);
    }
  });

  it("draws nothing for an empty library", () => {
    expect(placeLibrary(0, 0, HERO).layout.cells).toEqual([]);
  });
});
