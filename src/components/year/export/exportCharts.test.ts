// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { clockSpokes, decadeRows, libraryDots, MAX_DOTS, monthBars } from "./exportCharts";

const box = { x: 100, y: 200, w: 600, h: 400 };

const inside = (x: number, y: number) =>
  x >= box.x - 0.001 && x <= box.x + box.w + 0.001 && y >= box.y - 0.001 && y <= box.y + box.h + 0.001;

describe("monthBars", () => {
  const plays = [0, 0, 40, 80, 20, 0, 10, 10, 10, 10, 10, 10];
  const geo = monthBars(plays, box);

  it("draws twelve bars inside the box, heights in proportion to the plays", () => {
    expect(geo.bars).toHaveLength(12);
    for (const bar of geo.bars) {
      expect(inside(bar.x, bar.y)).toBe(true);
      expect(inside(bar.x + bar.w, bar.y + bar.h)).toBe(true);
    }
    expect(geo.bars[3].h / geo.bars[2].h).toBeCloseTo(2, 5);
  });

  it("keeps a stub for a month with no plays and marks the busiest", () => {
    expect(geo.bars[0].stub).toBe(true);
    expect(geo.bars[0].h).toBeGreaterThan(0);
    expect(geo.bars[0].h).toBeLessThan(geo.bars[6].h);
    expect(geo.bars.filter((b) => b.peak).map((b) => geo.bars.indexOf(b))).toEqual([3]);
  });

  it("stands every bar on one floor", () => {
    const floors = new Set(geo.bars.map((b) => Math.round(b.y + b.h)));
    expect(floors.size).toBe(1);
  });
});

describe("clockSpokes", () => {
  const hours = Array.from({ length: 24 }, (_, h) => (h === 23 ? 50 : 5));
  const geo = clockSpokes(hours, box);

  it("draws one spoke an hour, the busiest marked", () => {
    expect(geo.spokes).toHaveLength(24);
    expect(geo.spokes.filter((s) => s.peak).map((s) => s.hour)).toEqual([23]);
  });

  it("puts midnight straight up and noon straight down", () => {
    expect(geo.spokes[0].x1).toBeCloseTo(geo.cx, 5);
    expect(geo.spokes[0].y1).toBeLessThan(geo.cy);
    expect(geo.spokes[12].y1).toBeGreaterThan(geo.cy);
  });

  it("keeps the spokes and labels inside the box", () => {
    for (const s of geo.spokes) expect(inside(s.x2, s.y2)).toBe(true);
    for (const l of geo.labels) expect(inside(l.x, l.y)).toBe(true);
  });
});

describe("decadeRows", () => {
  it("leads with the first row and scales the rest to it", () => {
    const rows = decadeRows([100, 50], box, 120);
    expect(rows[0].lead).toBe(true);
    expect(rows[1].lead).toBe(false);
    expect(rows[1].w / rows[0].w).toBeCloseTo(0.5, 5);
    for (const r of rows) expect(r.y + r.h).toBeLessThanOrEqual(box.y + box.h);
  });
});

describe("libraryDots", () => {
  it("draws one dot an album and lights the played ones", () => {
    const geo = libraryDots(212, 164, box);
    expect(geo.dots).toHaveLength(212);
    expect(geo.played).toBe(164);
    for (const d of geo.dots) expect(inside(d.x, d.y)).toBe(true);
  });

  it("caps the dots and lights the played share past the cap", () => {
    const geo = libraryDots(2400, 600, box);
    expect(geo.dots).toHaveLength(MAX_DOTS);
    expect(geo.played).toBe(MAX_DOTS / 4);
  });

  it("draws nothing for an empty library", () => {
    expect(libraryDots(0, 0, box).dots).toEqual([]);
  });
});
