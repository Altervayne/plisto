// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { dayOnOrBefore, dayWindow, localDayOf, onThisDayDate, yearAfter } from "./onThisDayDate";

describe("onThisDayDate", () => {
  it("is the same calendar date a year earlier", () => {
    expect(onThisDayDate(new Date(2027, 11, 10, 15, 30))).toEqual({ year: 2026, month: 12, day: 10 });
    expect(onThisDayDate(new Date(2027, 0, 1, 0, 0))).toEqual({ year: 2026, month: 1, day: 1 });
  });

  it("maps 29 February to 28 February in the year before", () => {
    expect(onThisDayDate(new Date(2028, 1, 29))).toEqual({ year: 2027, month: 2, day: 28 });
  });

  it("keeps 28 February as is, leap year before or not", () => {
    expect(onThisDayDate(new Date(2029, 1, 28))).toEqual({ year: 2028, month: 2, day: 28 });
    expect(onThisDayDate(new Date(2028, 1, 28))).toEqual({ year: 2027, month: 2, day: 28 });
  });

  it("keeps 29 February when the earlier year has one", () => {
    expect(yearAfter({ year: 2027, month: 2, day: 28 })).toEqual({ year: 2028, month: 2, day: 28 });
    expect(yearAfter({ year: 2028, month: 2, day: 29 })).toEqual({ year: 2029, month: 2, day: 28 });
    expect(yearAfter({ year: 2024, month: 2, day: 29 })).toEqual({ year: 2025, month: 2, day: 28 });
  });
});

describe("dayWindow", () => {
  it("spans one local day, midnight to midnight", () => {
    const { from, to } = dayWindow({ year: 2026, month: 12, day: 10 });
    expect(new Date(from * 1000)).toEqual(new Date(2026, 11, 10));
    expect(new Date(to * 1000)).toEqual(new Date(2026, 11, 11));
  });

  it("rolls over a month and a year end", () => {
    expect(new Date(dayWindow({ year: 2026, month: 12, day: 31 }).to * 1000)).toEqual(new Date(2027, 0, 1));
    expect(new Date(dayWindow({ year: 2028, month: 2, day: 28 }).to * 1000)).toEqual(new Date(2028, 1, 29));
  });
});

describe("day order", () => {
  it("compares by year, then month, then day", () => {
    expect(dayOnOrBefore({ year: 2027, month: 9, day: 12 }, { year: 2027, month: 9, day: 12 })).toBe(true);
    expect(dayOnOrBefore({ year: 2027, month: 9, day: 13 }, { year: 2027, month: 9, day: 12 })).toBe(false);
    expect(dayOnOrBefore({ year: 2026, month: 12, day: 31 }, { year: 2027, month: 1, day: 1 })).toBe(true);
    expect(dayOnOrBefore({ year: 2027, month: 10, day: 1 }, { year: 2027, month: 9, day: 30 })).toBe(false);
  });

  it("reads a local day off a date", () => {
    expect(localDayOf(new Date(2026, 8, 12, 23, 59))).toEqual({ year: 2026, month: 9, day: 12 });
  });
});
