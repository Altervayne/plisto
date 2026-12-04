// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { HOLD_TIMEOUT_MS, HOLD_TOLERANCE_S, shownPosition } from "./seekHold";

const hold = { secs: 100, since: 1000 };

describe("shownPosition", () => {
  it("shows the position when there is no hold", () => {
    expect(shownPosition(null, 12, 5000)).toEqual({ value: 12, hold: null });
  });

  it("holds the target while the report is far from it", () => {
    expect(shownPosition(hold, 10, 1500)).toEqual({ value: 100, hold });
  });

  it("releases when the report lands within tolerance", () => {
    expect(shownPosition(hold, 100 - HOLD_TOLERANCE_S, 1500)).toEqual({ value: 99, hold: null });
  });

  it("releases when playback has moved a little past the target", () => {
    expect(shownPosition(hold, 100.8, 1500)).toEqual({ value: 100.8, hold: null });
  });

  it("keeps holding just outside the tolerance", () => {
    expect(shownPosition(hold, 100 + HOLD_TOLERANCE_S + 0.1, 1500).hold).toBe(hold);
  });

  it("releases at the timeout and gives back the real position", () => {
    expect(shownPosition(hold, 10, hold.since + HOLD_TIMEOUT_MS - 1).hold).toBe(hold);
    expect(shownPosition(hold, 10, hold.since + HOLD_TIMEOUT_MS)).toEqual({ value: 10, hold: null });
  });
});
