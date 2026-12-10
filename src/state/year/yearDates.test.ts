// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { nightEvening } from "./yearDates";

const at = (day: number, h: number, m = 0) => Math.floor(new Date(2027, 1, day, h, m).getTime() / 1000);

describe("nightEvening", () => {
  it("dates a night by its evening, also when it starts after midnight", () => {
    expect(nightEvening(at(13, 18), "en")).toBe("Saturday 13 February");
    expect(nightEvening(at(13, 23, 40), "en")).toBe("Saturday 13 February");
    expect(nightEvening(at(14, 1, 30), "en")).toBe("Saturday 13 February");
    expect(nightEvening(at(14, 5, 59), "en")).toBe("Saturday 13 February");
  });
});
