// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { dustNote } from "./dustNote";
import { createT } from "../../../../i18n";

const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime() / 1000;

describe("dustNote", () => {
  it("names the month alone within the current year", () => {
    expect(dustNote(local(2027, 7, 3), local(2027, 12, 10), "en", createT("en"))).toBe("Not played since July");
  });

  it("adds the year once the month is in an earlier year", () => {
    expect(dustNote(local(2026, 10, 3), local(2027, 12, 10), "en", createT("en"))).toBe(
      "Not played since October 2026",
    );
  });

  it("writes the month in the active language", () => {
    expect(dustNote(local(2027, 7, 3), local(2027, 12, 10), "fr", createT("fr"))).toBe("Pas écouté depuis juillet");
  });
});
