// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { MAX_CELLS, MAX_TICKS, clockSegments, hbars, libraryGrid, monthBars, paletteColor, repeatTicks } from "./chartGeometry";

describe("monthBars", () => {
  const plays = [0, 0, 40, 80, 20, 0, 0, 0, 0, 0, 0, 10];

  it("draws bars in proportion to the plays, on one floor", () => {
    const { bars } = monthBars(plays, 520, 280);
    expect(bars).toHaveLength(12);
    expect(bars[3].h / bars[2].h).toBeCloseTo(2);
    const floor = bars[3].y + bars[3].h;
    for (const bar of bars) expect(bar.y + bar.h).toBeCloseTo(floor);
  });

  it("keeps a month with no plays as a stub, shorter than any played month", () => {
    const { bars } = monthBars(plays, 520, 280);
    expect(bars[0].stub).toBe(true);
    expect(bars[11].stub).toBe(false);
    expect(bars[0].h).toBeLessThan(bars[11].h);
  });

  it("marks the busiest month only", () => {
    const { bars } = monthBars(plays, 520, 280);
    expect(bars.flatMap((b, i) => (b.peak ? [i] : []))).toEqual([3]);
  });

  it("fits twelve bars in the width", () => {
    const { bars } = monthBars(plays, 300, 120);
    expect(bars[11].x + bars[11].w).toBeCloseTo(300);
  });

  it("marks no peak in a year with no plays", () => {
    expect(monthBars(new Array<number>(12).fill(0), 300, 120).bars.some((b) => b.peak)).toBe(false);
  });
});

describe("clockSegments", () => {
  const hours = Array.from({ length: 24 }, (_, h) => (h === 23 ? 130 : h === 5 ? 0 : 20));

  it("turns one segment per hour, midnight at the top", () => {
    const { segments } = clockSegments(hours, 360);
    expect(segments).toHaveLength(24);
    expect(segments[0].angle).toBe(0);
    expect(segments[6].angle).toBe(90);
  });

  it("lights the busiest hour and makes it the longest", () => {
    const { segments } = clockSegments(hours, 360);
    expect(segments.filter((s) => s.hot).map((s) => s.hour)).toEqual([23]);
    expect(Math.max(...segments.map((s) => s.h))).toBe(segments[23].h);
  });

  it("keeps a sliver for an hour with no plays", () => {
    expect(clockSegments(hours, 360).segments[5].h).toBeGreaterThan(0);
  });
});

describe("hbars", () => {
  it("scales bar lengths to the largest value and leads with the first row", () => {
    const rows = hbars([46, 23, 0], 440, 64);
    expect(rows[1].w / rows[0].w).toBeCloseTo(0.5);
    expect(rows[2].w).toBe(0);
    expect(rows[0].lead).toBe(true);
    expect(rows[1].lead).toBe(false);
    expect(rows[0].x).toBe(64);
  });
});

describe("repeatTicks", () => {
  it("draws one tick a play with the best day's run lit", () => {
    const { ticks } = repeatTicks(58, 9);
    expect(ticks).toHaveLength(58);
    expect(ticks.filter((t) => t.hot)).toHaveLength(9);
  });

  it("thins the ticks past the cap, the lit run in step", () => {
    const { ticks } = repeatTicks(400, 40);
    expect(ticks.length).toBeLessThanOrEqual(MAX_TICKS);
    expect(ticks.filter((t) => t.hot).length).toBe(Math.round(40 / Math.ceil(400 / MAX_TICKS)));
  });

  it("lights nothing when no day had more than one play", () => {
    expect(repeatTicks(12, 1).ticks.some((t) => t.hot)).toBe(false);
  });
});

describe("libraryGrid", () => {
  it("draws one square an album, the played ones lit, inside the box", () => {
    const grid = libraryGrid(212, 164, 440, 300);
    expect(grid.cells).toHaveLength(212);
    expect(grid.cells.filter((c) => c.lit)).toHaveLength(164);
    expect(grid.width).toBeLessThanOrEqual(440);
    expect(grid.height).toBeLessThanOrEqual(300);
  });

  it("lets a square stand for several albums in a huge library", () => {
    const grid = libraryGrid(6000, 3000, 440, 300);
    expect(grid.per).toBe(5);
    expect(grid.cells.length).toBeLessThanOrEqual(MAX_CELLS);
    expect(grid.cells.filter((c) => c.lit)).toHaveLength(600);
    expect(grid.height).toBeLessThanOrEqual(300);
  });

  it("is empty for an empty library", () => {
    expect(libraryGrid(0, 0, 440, 300).cells).toEqual([]);
  });
});

describe("paletteColor", () => {
  it("reads the dominant colour, or none", () => {
    expect(paletteColor([[10, 20, 30]])).toBe("rgb(10,20,30)");
    expect(paletteColor(null)).toBeNull();
    expect(paletteColor([])).toBeNull();
  });
});
