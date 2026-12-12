// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { RANKS, createMonolithsMotion, pillLift, pillTarget, stepMonoliths } from "./motion";

// -- Type Imports --
import type { MonolithsSignal } from "./motion";

const sig = (level: number, beat = 0): MonolithsSignal => ({ bands: new Float32Array(24).fill(level), beat });

describe("stepMonoliths", () => {
  it("lands on the spectrum on its first step, bass beside the cover loudest of a sloping spectrum", () => {
    const m = createMonolithsMotion();
    const bands = Float32Array.from({ length: 24 }, (_, i) => 1 - i / 24);
    stepMonoliths(m, { bands, beat: 0 }, 0, 0, 8);
    expect(m.h[0]).toBeCloseTo(pillTarget(bands, 0, 8), 6);
    expect(m.h[0]).toBeGreaterThan(m.h[7]);
  });

  it("eases the front rank toward a louder spectrum, not at once", () => {
    const m = createMonolithsMotion();
    stepMonoliths(m, sig(0.1), 0, 0, 6);
    const before = m.h[0];
    stepMonoliths(m, sig(1), 1 / 60, 1 / 60, 6);
    expect(m.h[0]).toBeGreaterThan(before);
    expect(m.h[0]).toBeLessThan(pillTarget(sig(1).bands, 0, 6));
  });

  it("leaves the front rank behind on a beat and steps every older rank back one place", () => {
    const m = createMonolithsMotion();
    stepMonoliths(m, sig(0.6), 0, 0, 6);
    const stood = Float32Array.from(m.h);
    const older = m.ranks[0];
    stepMonoliths(m, sig(0.6, 1), 1 / 60, 1 / 60, 6);
    expect(m.ranks).toHaveLength(RANKS);
    expect(Array.from(m.ranks[0].slice(0, 6))).toEqual(Array.from(stood.slice(0, 6)));
    expect(m.ranks[1]).toBe(older);
  });

  it("starts the step on a beat and settles it back to nothing", () => {
    const m = createMonolithsMotion();
    stepMonoliths(m, sig(0.5, 1), 1 / 60, 0, 6);
    expect(m.step).toBeGreaterThan(0.8);
    for (let i = 1; i <= 120; i++) stepMonoliths(m, sig(0.5), 1 / 60, i / 60, 6);
    expect(m.step).toBeLessThan(0.001);
  });
});

describe("pillLift", () => {
  it("lifts the nearest pill first and lets the far ones follow", () => {
    const list = [{ t: 0, a: 1 }];
    expect(pillLift(list, 0.05, 0)).toBeGreaterThan(pillLift(list, 0.05, 10));
    expect(pillLift(list, 0.5 + 10 * 0.04, 10)).toBeGreaterThan(0);
  });

  it("is zero before the beat and after the lift has gone", () => {
    const list = [{ t: 1, a: 1 }];
    expect(pillLift(list, 0.5, 0)).toBe(0);
    expect(pillLift(list, 3, 0)).toBe(0);
  });
});
