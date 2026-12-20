// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  driftCancelledNext,
  easeProgress,
  markedRow,
  runStart,
  WIND_DOWN_DIM,
  windDownDim,
  windDownDrifts,
  windDownEase,
  windDownPhase,
} from "./windDownModel";

describe("windDownPhase", () => {
  it("reads the state, and no status as off", () => {
    expect(windDownPhase(null)).toBe("off");
    expect(windDownPhase({ state: "on", rest_index: 3 })).toBe("on");
    expect(
      windDownPhase({ state: "easing", rest_index: 3, fade_from_secs: 10 }),
    ).toBe("easing");
    expect(windDownPhase({ state: "rested" })).toBe("rested");
  });
});

describe("easeProgress", () => {
  it("runs 0 to 1 across the fade window", () => {
    expect(easeProgress(240, 300, 240)).toBe(0);
    expect(easeProgress(270, 300, 240)).toBeCloseTo(0.5);
    expect(easeProgress(300, 300, 240)).toBe(1);
  });

  it("clamps outside the window", () => {
    expect(easeProgress(100, 300, 240)).toBe(0);
    expect(easeProgress(400, 300, 240)).toBe(1);
  });

  it("stays 0 for an unknown length and steps at a zero-length window", () => {
    expect(easeProgress(50, 0, 0)).toBe(0);
    expect(easeProgress(5, 10, 10)).toBe(0);
    expect(easeProgress(10, 10, 10)).toBe(1);
  });
});

describe("windDownEase", () => {
  it("is 0 off and on, 1 rested, and the progress while easing", () => {
    expect(windDownEase(null, 250, 300)).toBe(0);
    expect(windDownEase({ state: "on", rest_index: 2 }, 250, 300)).toBe(0);
    expect(windDownEase({ state: "rested" }, 0, 0)).toBe(1);
    expect(
      windDownEase(
        { state: "easing", rest_index: 2, fade_from_secs: 240 },
        270,
        300,
      ),
    ).toBeCloseTo(0.5);
  });
});

describe("markedRow", () => {
  it("marks the rest row while on or easing, never when rested", () => {
    expect(markedRow({ state: "on", rest_index: 4 })).toBe(4);
    expect(
      markedRow({ state: "easing", rest_index: 4, fade_from_secs: 1 }),
    ).toBe(4);
    expect(markedRow({ state: "rested" })).toBeNull();
    expect(markedRow(null)).toBeNull();
  });
});

describe("runStart", () => {
  it("walks back over rows of the same album", () => {
    expect(runStart([1, 1, 1, 2, 2], 2)).toBe(0);
    expect(runStart([9, 1, 1, 1, 2], 3)).toBe(1);
  });

  it("is the row itself for a single or an unfiled track", () => {
    expect(runStart([1, null, 2], 1)).toBe(1);
    expect(runStart([1, 2, 3], 2)).toBe(2);
  });
});

describe("windDownDim", () => {
  it("runs from none to the rested dim with the ease", () => {
    expect(windDownDim(0)).toBe(0);
    expect(windDownDim(0.5)).toBeCloseTo(WIND_DOWN_DIM / 2);
    expect(windDownDim(1)).toBe(WIND_DOWN_DIM);
  });

  it("holds inside its range", () => {
    expect(windDownDim(-1)).toBe(0);
    expect(windDownDim(2)).toBe(WIND_DOWN_DIM);
  });
});

describe("windDownDrifts", () => {
  it("drifts from the ease until the next play", () => {
    expect(windDownDrifts("off")).toBe(false);
    expect(windDownDrifts("on")).toBe(false);
    expect(windDownDrifts("easing")).toBe(true);
    expect(windDownDrifts("rested")).toBe(true);
  });

  it("stops drifting once a pick has cancelled it", () => {
    expect(windDownDrifts("easing", true)).toBe(false);
    expect(windDownDrifts("rested", true)).toBe(false);
  });
});

describe("driftCancelledNext", () => {
  it("is set by a pick during the ease or while rested", () => {
    expect(driftCancelledNext("easing", false, true)).toBe(true);
    expect(driftCancelledNext("rested", false, true)).toBe(true);
  });

  it("is not set by a pick before the ease or with wind-down off", () => {
    expect(driftCancelledNext("on", false, true)).toBe(false);
    expect(driftCancelledNext("off", false, true)).toBe(false);
  });

  it("holds through the ease and rest once set", () => {
    expect(driftCancelledNext("easing", true, false)).toBe(true);
    expect(driftCancelledNext("rested", true, false)).toBe(true);
  });

  it("clears when wind-down ends or the next play starts", () => {
    expect(driftCancelledNext("on", true, false)).toBe(false);
    expect(driftCancelledNext("off", true, false)).toBe(false);
  });
});
