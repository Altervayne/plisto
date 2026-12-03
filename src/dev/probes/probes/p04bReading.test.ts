// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { ageLabel, formatBlock, parseStoredSalt, reuseReading, serializeSalt } from "./p04bReading";

describe("reuseReading", () => {
  it("reads under the limit as reused and at or over it as not", () => {
    expect(reuseReading(120)).toContain("reused");
    expect(reuseReading(299.9)).toContain("reused");
    expect(reuseReading(300)).toContain("no reuse");
    expect(reuseReading(2400)).toContain("no reuse");
  });

  it("refuses a time that is not a number", () => {
    expect(reuseReading(Number.NaN)).toBe("not a number");
  });
});

describe("formatBlock", () => {
  it("indents the rows under the title", () => {
    expect(formatBlock("(a)", ["x: 1 ms", "y: 2 ms"])).toBe("(a)\n  x: 1 ms\n  y: 2 ms");
  });
});

describe("stored salt", () => {
  it("round-trips", () => {
    expect(parseStoredSalt(serializeSalt({ salt: "ab12", at: 5 }))).toEqual({ salt: "ab12", at: 5 });
  });

  it("returns null for nothing, junk and a wrong shape", () => {
    expect(parseStoredSalt(null)).toBeNull();
    expect(parseStoredSalt("{not json")).toBeNull();
    expect(parseStoredSalt('{"salt":"","at":1}')).toBeNull();
    expect(parseStoredSalt('{"salt":"a"}')).toBeNull();
  });
});

describe("ageLabel", () => {
  it("counts minutes, then hours", () => {
    expect(ageLabel(0, 5 * 60_000)).toBe("5 min ago");
    expect(ageLabel(0, 3 * 3_600_000)).toBe("3 h ago");
  });
});
