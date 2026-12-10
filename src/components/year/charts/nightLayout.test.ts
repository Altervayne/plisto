// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { nightLayout, stripOffset } from "./nightLayout";

const at = (day: number, h: number, m = 0) => Math.floor(new Date(2027, 2, day, h, m).getTime() / 1000);

describe("stripOffset", () => {
  it("counts hours after 18:00, across midnight", () => {
    expect(stripOffset(18)).toBe(0);
    expect(stripOffset(23)).toBe(5);
    expect(stripOffset(0)).toBe(6);
    expect(stripOffset(2.5)).toBe(8.5);
  });
});

describe("nightLayout", () => {
  it("spans the session and spaces one tick per play through it", () => {
    const { span, ticks } = nightLayout(at(13, 21), at(14, 3), 6, 120);
    expect(span.x).toBeCloseTo(30);
    expect(span.w).toBeCloseTo(60);
    expect(ticks).toHaveLength(6);
    expect(ticks[0]).toBeCloseTo(35);
    expect(ticks[5]).toBeCloseTo(85);
  });

  it("holds a session that starts before 18:00 or runs past 06:00 to the strip", () => {
    const { span, ticks } = nightLayout(at(13, 16), at(14, 8), 4, 120);
    expect(span.x).toBe(0);
    expect(span.w).toBeLessThanOrEqual(120);
    expect(ticks.every((x) => x >= 0 && x <= 120)).toBe(true);
  });

  it("draws no ticks for no tracks", () => {
    expect(nightLayout(at(13, 21), at(14, 1), 0, 120).ticks).toEqual([]);
  });
});
