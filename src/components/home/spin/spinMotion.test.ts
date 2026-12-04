// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  SPIN,
  coast,
  liftPose,
  recordPose,
  settleDrop,
  shelfStretch,
  sleevePose,
  slideCurve,
  spinPlan,
} from "./spinMotion";

describe("coast", () => {
  it("runs from rest to the landing", () => {
    expect(coast(0)).toBe(0);
    expect(coast(1)).toBeCloseTo(1, 10);
  });

  it("never runs backward, and covers most of the way early under friction", () => {
    let last = 0;
    for (let u = 0.01; u <= 1; u += 0.01) {
      expect(coast(u)).toBeGreaterThanOrEqual(last);
      last = coast(u);
    }
    expect(coast(0.5)).toBeGreaterThan(0.8);
  });
});

describe("slideCurve", () => {
  it("starts in the sleeve and comes to rest at 1", () => {
    expect(slideCurve(0)).toBe(0);
    expect(slideCurve(1)).toBeCloseTo(1, 10);
  });

  it("pulls past the rest point by the overshoot, then settles back", () => {
    expect(slideCurve(0.78)).toBeCloseTo(1 + SPIN.slideOvershoot, 10);
    expect(slideCurve(0.9)).toBeGreaterThan(1);
    expect(slideCurve(0.9)).toBeLessThan(1 + SPIN.slideOvershoot);
  });

  it("sinks the sleeve only once the record turns back, and lifts it again at rest", () => {
    expect(settleDrop(0.5)).toBe(0);
    expect(settleDrop(0.89)).toBeGreaterThan(0);
    expect(settleDrop(1)).toBeCloseTo(0, 10);
  });
});

describe("shelfStretch", () => {
  it("leaves a shelf that fits its stage as it is", () => {
    expect(shelfStretch(448, 172)).toBe(1);
    expect(shelfStretch(0, 172)).toBe(1);
    expect(shelfStretch(800, 0)).toBe(1);
  });

  it("widens the far steps on a wide stage, within its cap", () => {
    const wide = shelfStretch(708, 172);
    expect(wide).toBeGreaterThan(1.5);
    expect(wide).toBeLessThan(2.5);
    expect(shelfStretch(4000, 172)).toBe(2.5);
  });

  it("moves only the far sleeves", () => {
    expect(sleevePose(11, 10, 99, 0, 172, 0, 2).x).toBeCloseTo(
      sleevePose(11, 10, 99, 0, 172).x,
      10,
    );
    expect(sleevePose(12, 10, 99, 0, 172, 0, 2).x).toBeGreaterThan(
      sleevePose(12, 10, 99, 0, 172).x,
    );
  });
});

describe("sleevePose", () => {
  it("mirrors a sleeve on each side of the shelf position", () => {
    for (const d of [0.4, 1, 1.7, 3]) {
      const right = sleevePose(10 + d, 10, 99, 0, 172);
      const left = sleevePose(10 - d, 10, 99, 0, 172);
      expect(left.x).toBeCloseTo(-right.x, 10);
      expect(left.rotation).toBeCloseTo(-right.rotation, 10);
      expect(left.z).toBeCloseTo(right.z, 10);
      expect(left.veil).toBeCloseTo(right.veil, 10);
      expect(left.opacity).toBeCloseTo(right.opacity, 10);
    }
  });

  it("keeps the mirror once the neighbours step aside", () => {
    const right = sleevePose(11, 10, 10, 1, 172);
    const left = sleevePose(9, 10, 10, 1, 172);
    expect(left.x).toBeCloseTo(-right.x, 10);
    expect(right.x).toBeCloseTo(SPIN.step1 * 172 + SPIN.spread, 10);
  });

  it("sets the landed pick front and left by the shift, unveiled", () => {
    const pick = sleevePose(10, 10, 10, 1, 172, 2);
    expect(pick.front).toBe(true);
    expect(pick.x).toBeCloseTo(-SPIN.shift * 172, 10);
    expect(pick.y).toBe(2);
    expect(pick.veil).toBe(0);
    expect(pick.opacity).toBe(1);
  });

  it("fades the far sleeves out", () => {
    expect(sleevePose(14, 10, 99, 0, 172).opacity).toBe(0);
    expect(sleevePose(12, 10, 99, 0, 172).opacity).toBe(1);
  });
});

describe("recordPose", () => {
  it("rests in the sleeve at 0 and rolls as far as it slides", () => {
    expect(recordPose(0, 172)).toEqual({ dx: 0, turn: 0 });
    const out = recordPose(1, 172);
    expect(out.dx).toBeCloseTo(172 * 0.96 * SPIN.slideOut, 10);
    expect(out.turn).toBeCloseTo((out.dx / (Math.PI * 172 * 0.96)) * 360, 10);
  });
});

describe("spinPlan", () => {
  it("crossfades with reduced motion and never moves the shelf", () => {
    expect(spinPlan(true, true)).toEqual(["fadeOut", "fadeIn"]);
  });

  it("slips the record back in before a spin from a landed pick", () => {
    expect(spinPlan(false, true)).toEqual([
      "return",
      "windup",
      "coast",
      "settle",
      "spread",
      "slide",
    ]);
    expect(spinPlan(false, false)[0]).toBe("windup");
  });
});

describe("liftPose", () => {
  it("rests untouched at 0", () => {
    expect(liftPose(0)).toEqual({ scale: 1, slide: 0, turn: 0, others: 1 });
  });

  it("grows the pick, slides and turns its record, and clears the neighbours at 1", () => {
    const up = liftPose(1);
    expect(up.scale).toBeCloseTo(1 + SPIN.liftGrow, 10);
    expect(up.slide).toBeCloseTo(SPIN.liftSlide, 10);
    expect(up.turn).toBeCloseTo(SPIN.liftTurn, 10);
    expect(up.others).toBe(0);
  });
});
