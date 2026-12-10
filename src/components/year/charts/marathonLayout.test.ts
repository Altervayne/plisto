// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { marathonLayout } from "./marathonLayout";

const at = (day: number, h: number, m = 0) => Math.floor(new Date(2027, 11, day, h, m).getTime() / 1000);

describe("marathonLayout", () => {
  it("lays a run across midnight over its real hours, with the night it crossed", () => {
    const { span, ticks, nights, midnights } = marathonLayout(at(5, 7, 22), at(6, 12, 13), 531, 300);
    expect(span.x).toBeCloseTo((22 / 60) * 10);
    expect(span.x + span.w).toBeCloseTo((29 + 13 / 60) * 10);
    expect(ticks).toHaveLength(531);
    expect(ticks.every((x) => x >= span.x && x <= span.x + span.w)).toBe(true);
    expect(nights).toHaveLength(1);
    expect(nights[0].x).toBeCloseTo(110);
    expect(nights[0].w).toBeCloseTo(120);
    expect(midnights).toEqual([{ x: expect.closeTo(170) as number, at: at(6, 0) }]);
  });

  it("holds an evening's night to the axis and marks no midnight inside one day", () => {
    const { nights, midnights } = marathonLayout(at(5, 13), at(5, 20, 30), 10, 160);
    expect(midnights).toEqual([]);
    expect(nights).toHaveLength(1);
    expect(nights[0].x).toBeCloseTo(100);
    expect(nights[0].x + nights[0].w).toBeCloseTo(160);
  });

  it("draws no ticks for no tracks", () => {
    expect(marathonLayout(at(5, 9), at(5, 14), 0, 100).ticks).toEqual([]);
  });
});
