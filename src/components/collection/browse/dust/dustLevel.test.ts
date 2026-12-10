// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { DUST, dustLevel, dustSince } from "./dustLevel";

const DAY = 86400;
const MONTH = 30.4375 * DAY;
const NOW = Date.UTC(2027, 11, 10) / 1000;
const FLOORS = { logStart: Date.UTC(2026, 8, 12) / 1000, lastReset: null };

describe("dustLevel", () => {
  it("leaves a record played under three months ago clean", () => {
    expect(dustLevel(NOW - 89 * DAY, NOW)).toBe(0);
    expect(dustLevel(NOW, NOW)).toBe(0);
  });

  it("starts light at three months", () => {
    expect(dustLevel(NOW - 3 * MONTH, NOW)).toBeCloseTo(DUST.lightLevel);
  });

  it("reaches heavy at twelve months and stays there", () => {
    expect(dustLevel(NOW - 12 * MONTH, NOW)).toBe(1);
    expect(dustLevel(NOW - 40 * MONTH, NOW)).toBe(1);
  });

  it("eases up between light and heavy", () => {
    const levels = [3, 4, 6, 7.5, 9, 11, 12].map((m) => dustLevel(NOW - m * MONTH, NOW));
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1]);
    // Eased, not linear: the first month past light adds less than a middle month.
    const step = (a: number, b: number) => dustLevel(NOW - b * MONTH, NOW) - dustLevel(NOW - a * MONTH, NOW);
    expect(step(3, 4)).toBeLessThan(step(7, 8));
  });

  it("has no dust for a play dated in the future", () => {
    expect(dustLevel(NOW + DAY, NOW)).toBe(0);
  });

  it("has no dust without a play log", () => {
    expect(dustLevel(null, NOW)).toBe(0);
  });
});

describe("dustSince", () => {
  it("counts from the last play when it is the latest", () => {
    const played = NOW - 200 * DAY;
    expect(dustSince(played, FLOORS.logStart - DAY, FLOORS)).toBe(played);
  });

  it("never counts from before the play log began", () => {
    const filed = Date.UTC(2019, 0, 1) / 1000;
    expect(dustSince(null, filed, FLOORS)).toBe(FLOORS.logStart);
    // The log began on 12 September 2026, so the first light dust shows three months on.
    const since = dustSince(null, filed, FLOORS);
    expect(dustLevel(since, Date.UTC(2026, 11, 11) / 1000)).toBe(0);
    expect(dustLevel(since, Date.UTC(2026, 11, 13) / 1000)).toBeGreaterThan(0);
  });

  it("counts from the filing of a record added after the log began", () => {
    const filed = NOW - 30 * DAY;
    expect(dustSince(null, filed, FLOORS)).toBe(filed);
    expect(dustLevel(dustSince(null, filed, FLOORS), NOW)).toBe(0);
  });

  it("floors at the last reset, so a reset does not dust the shelf at once", () => {
    const reset = NOW - 10 * DAY;
    const floors = { ...FLOORS, lastReset: reset };
    const longAgo = NOW - 600 * DAY;
    expect(dustSince(longAgo, longAgo, floors)).toBe(reset);
    expect(dustLevel(dustSince(longAgo, longAgo, floors), NOW)).toBe(0);
  });

  it("is null with no play log at all", () => {
    expect(dustSince(null, NOW - 900 * DAY, { logStart: null, lastReset: null })).toBeNull();
  });
});
