// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { coverGlideAt, cubicBezier, easeOf, glideRect, startCoverGlide, type CoverGlide } from "./coverGlide";

const linear = (t: number) => t;
const glide = (over: Partial<CoverGlide> = {}): CoverGlide => ({
  from: [100, 100, 50, 50],
  to: [300, 200, 150, 150],
  start: 1000,
  duration: 200,
  ease: linear,
  ...over,
});

describe("cubicBezier", () => {
  it("pins both ends and follows the curve between", () => {
    const ease = cubicBezier(0.2, 0.7, 0.3, 1);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeGreaterThan(0.5);
    expect(ease(0.25)).toBeLessThan(ease(0.5));
  });

  it("reads the diagonal as linear", () => {
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 6);
  });
});

describe("easeOf", () => {
  it("parses a cubic-bezier value and the keywords", () => {
    expect(easeOf("cubic-bezier(0.2, 0.7, 0.3, 1)", "linear")(0.5)).toBeCloseTo(cubicBezier(0.2, 0.7, 0.3, 1)(0.5), 9);
    expect(easeOf("linear", "ease")(0.4)).toBeCloseTo(0.4, 6);
  });

  it("falls back on a value it cannot read", () => {
    expect(easeOf("steps(4)", "linear")(0.4)).toBeCloseTo(0.4, 6);
  });
});

describe("glideRect", () => {
  it("runs from the old rect to the new one, straight", () => {
    expect(glideRect(glide(), 1000)).toEqual([100, 100, 50, 50]);
    expect(glideRect(glide(), 1100)).toEqual([200, 150, 100, 100]);
  });

  it("holds the start rect before its start", () => {
    expect(glideRect(glide(), 900)).toEqual([100, 100, 50, 50]);
  });

  it("applies the easing to the progress", () => {
    expect(glideRect(glide({ ease: (t) => t * t }), 1100)).toEqual([150, 125, 75, 75]);
  });

  it("ends at its duration, and at once without one", () => {
    expect(glideRect(glide(), 1200)).toBeNull();
    expect(glideRect(glide({ duration: 0 }), 1000)).toBeNull();
  });
});

describe("coverGlideAt", () => {
  it("reads a frame's glide while it runs, then reads none so the measured rect stands", () => {
    const frame = {};
    startCoverGlide(frame, glide());
    expect(coverGlideAt(frame, 1100)).toEqual([200, 150, 100, 100]);
    expect(coverGlideAt(frame, 1200)).toBeNull();
    expect(coverGlideAt(frame, 1100)).toBeNull();
  });

  it("keeps glides apart per frame", () => {
    const a = {};
    const b = {};
    startCoverGlide(a, glide());
    expect(coverGlideAt(b, 1100)).toBeNull();
  });

  it("starts no glide that goes nowhere, and clears one running", () => {
    const frame = {};
    startCoverGlide(frame, glide());
    startCoverGlide(frame, glide({ to: [100, 100, 50, 50] }));
    expect(coverGlideAt(frame, 1100)).toBeNull();
  });
});
