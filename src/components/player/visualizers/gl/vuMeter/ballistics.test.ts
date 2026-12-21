// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createVuMotion, needleTargets, stepVu } from "./ballistics";

// -- Type Imports --
import type { VuSignal } from "./ballistics";

const sig = (o: Partial<VuSignal>): VuSignal => ({ drive: 1, loudness: 0.5, bassHit: 0, midHit: 0, ...o });

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe("needleTargets", () => {
  it("under Calm reads the loudness alone, whatever the bands", () => {
    const r = lcg(7);
    const a = Array.from({ length: 24 }, r);
    const b = Array.from({ length: 24 }, r);
    expect(needleTargets(sig({ drive: 0 }), a)).toEqual(needleTargets(sig({ drive: 0 }), b));
  });
});

describe("stepVu", () => {
  it("rises with a small overshoot and settles on the target", () => {
    const m = createVuMotion();
    const s = sig({ drive: 0, loudness: 0.8 });
    const target = needleTargets(s, [])[0];
    let top = 0;
    for (let i = 0; i < 180; i++) {
      stepVu(m, s, [], 1 / 60, true, false);
      top = Math.max(top, m.n[0]);
    }
    expect(top).toBeGreaterThan(target);
    expect(top).toBeLessThan(target * 1.15);
    expect(m.n[0]).toBeCloseTo(target, 3);
  });

  it("keeps the peak lamp dark under Calm and lights it on a hit otherwise", () => {
    const calm = createVuMotion();
    stepVu(calm, sig({ drive: 0, bassHit: 1 }), [], 1 / 60, true, false);
    expect(calm.peak).toBe(0);
    const live = createVuMotion();
    stepVu(live, sig({ bassHit: 1 }), new Array(24).fill(0.5), 1 / 60, true, false);
    expect(live.peak).toBeGreaterThan(0.8);
  });

  it("sets a still on its targets with no history", () => {
    const m = createVuMotion();
    const s = sig({ drive: 0, loudness: 0.3 });
    stepVu(m, s, [], 1 / 60, true, true);
    expect(m.n).toEqual(needleTargets(s, []));
    expect(m.glow).toBe(0.3);
  });
});
