// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { parseStamp } from "./stampInput";

describe("a typed stamp", () => {
  it("reads seconds alone, m:ss and mm:ss", () => {
    expect(parseStamp("43.55")).toBe(43550);
    expect(parseStamp("0:43.55")).toBe(43550);
    expect(parseStamp("00:43.55")).toBe(43550);
    expect(parseStamp("2:05")).toBe(125000);
    expect(parseStamp("125.5")).toBe(125500);
    expect(parseStamp(" 00:43.4 ")).toBe(43400);
  });

  it("takes a decimal comma", () => {
    expect(parseStamp("00:43,4")).toBe(43400);
    expect(parseStamp("43,55")).toBe(43550);
  });

  it("rounds a third decimal digit to the hundredth", () => {
    expect(parseStamp("43.555")).toBe(43560);
    expect(parseStamp("43.554")).toBe(43550);
    expect(parseStamp("0:59.999")).toBe(60000);
  });

  it("refuses text that is not a time", () => {
    for (const text of ["", "abc", "1:75", "5:5", "1:005", "43.", ".5", "-1", "1:2:3", "43.5555", "1;30", "4 3"]) {
      expect(parseStamp(text)).toBeNull();
    }
  });
});
