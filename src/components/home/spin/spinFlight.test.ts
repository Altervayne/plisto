// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { FLIGHT, flightRect, leavePlan, measurable } from "./spinFlight";
import { SPIN } from "./spinMotion";

const BOX = { x: 120, y: 340, w: 172, h: 172 };
const PLAYER = { x: 610, y: 150, w: 320, h: 320 };

describe("flightRect", () => {
  it("starts on the box and lands on the Player's cover", () => {
    expect(flightRect(BOX, PLAYER, 0)).toEqual(BOX);
    const end = flightRect(BOX, PLAYER, 1);
    for (const key of ["x", "y", "w", "h"] as const) expect(end[key]).toBeCloseTo(PLAYER[key], 10);
  });

  it("never overshoots either end, and clamps a stray progress", () => {
    for (let t = 0; t <= 1; t += 0.05) {
      const r = flightRect(BOX, PLAYER, t);
      expect(r.x).toBeGreaterThanOrEqual(BOX.x);
      expect(r.x).toBeLessThanOrEqual(PLAYER.x + 1e-9);
      expect(r.w).toBeGreaterThanOrEqual(BOX.w);
      expect(r.w).toBeLessThanOrEqual(PLAYER.w + 1e-9);
    }
    expect(flightRect(BOX, PLAYER, -1)).toEqual(BOX);
    expect(flightRect(BOX, PLAYER, 2).w).toBeCloseTo(PLAYER.w, 10);
  });

  it("shrinks into a corner tile as readily as it grows", () => {
    const corner = { x: 260, y: 40, w: 96, h: 96 };
    expect(flightRect(BOX, corner, 0.5).w).toBeCloseTo((BOX.w + corner.w) / 2, 10);
  });
});

describe("measurable", () => {
  it("rejects a box with no size", () => {
    expect(measurable(BOX)).toBe(true);
    expect(measurable({ x: 0, y: 0, w: 0, h: 172 })).toBe(false);
    expect(measurable({ x: 0, y: 0, w: 172, h: 0 })).toBe(false);
  });
});

describe("leavePlan", () => {
  it("flies only with motion allowed and a cover on show", () => {
    expect(leavePlan(false, true)).toBe("fly");
    expect(leavePlan(true, true)).toBe("fade");
    expect(leavePlan(false, false)).toBe("fade");
  });
});

describe("timing", () => {
  it("keeps the whole hand-off near a second", () => {
    const total = SPIN.liftMs + FLIGHT.paneOutMs + FLIGHT.flyMs + FLIGHT.landMs;
    expect(total).toBeGreaterThanOrEqual(900);
    expect(total).toBeLessThanOrEqual(1300);
    expect(FLIGHT.paneInMs).toBeLessThanOrEqual(FLIGHT.flyMs);
  });
});
