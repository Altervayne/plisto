// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { splitWas } from "./TimingKeys";

describe("splitWas", () => {
  it("splits a restamp sentence around the old time", () => {
    expect(splitWas("Line 7 at 00:44.10, was 00:43.55 The end was dropped.", "00:43.55")).toEqual({
      before: "Line 7 at 00:44.10, was ",
      was: "00:43.55",
      after: " The end was dropped.",
    });
  });

  it("is null without an old time or when the text lacks it", () => {
    expect(splitWas("Line 7 at 00:44.10", null)).toBeNull();
    expect(splitWas("Line 7 at 00:44.10", "00:43.55")).toBeNull();
  });
});
