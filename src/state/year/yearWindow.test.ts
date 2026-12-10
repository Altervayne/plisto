// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { currentYear, doorModel, isRunning, switchYears } from "./yearWindow";

const DEC_2027 = new Date(2027, 11, 10);
const JAN_2027 = new Date(2027, 0, 3);

describe("doorModel", () => {
  it("is a plain button on the one year with plays", () => {
    const door = doorModel([{ year: 2026, plays: 486 }, { year: 2027, plays: 0 }], new Date(2027, 5, 1));
    expect(door).toEqual({ kind: "year", years: [2026], target: 2026 });
  });

  it("is a menu newest first once two years have plays", () => {
    const door = doorModel([{ year: 2026, plays: 486 }, { year: 2027, plays: 1102 }], DEC_2027);
    expect(door).toEqual({ kind: "menu", years: [2027, 2026], target: 2027 });
  });

  it("keeps pointing at the year just ended in January", () => {
    const door = doorModel([{ year: 2026, plays: 486 }, { year: 2027, plays: 0 }], JAN_2027);
    expect(door.target).toBe(2026);
    expect(door.kind).toBe("year");
  });

  it("offers the current year, sealed, when nothing was ever played", () => {
    expect(doorModel([{ year: 2026, plays: 0 }], new Date(2026, 11, 10))).toEqual({
      kind: "year",
      years: [2026],
      target: 2026,
    });
    expect(doorModel([], new Date(2026, 11, 10)).target).toBe(2026);
  });

  it("sorts an unordered list", () => {
    const door = doorModel(
      [{ year: 2028, plays: 5 }, { year: 2026, plays: 5 }, { year: 2027, plays: 5 }],
      new Date(2028, 1, 1),
    );
    expect(door.years).toEqual([2028, 2027, 2026]);
  });
});

describe("switchYears", () => {
  it("lists the years oldest first for the page, and only when there is a choice", () => {
    expect(switchYears({ kind: "menu", years: [2027, 2026], target: 2027 })).toEqual([2026, 2027]);
    expect(switchYears({ kind: "year", years: [2026], target: 2026 })).toBeNull();
  });
});

describe("running year", () => {
  it("reads the calendar year of the date", () => {
    expect(currentYear(DEC_2027)).toBe(2027);
    expect(isRunning(2027, DEC_2027)).toBe(true);
    expect(isRunning(2026, DEC_2027)).toBe(false);
  });
});
