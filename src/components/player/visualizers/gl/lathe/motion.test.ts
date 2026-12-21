// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { CUT_BUCKETS, createLatheMotion, cutPitch, cutRing, readWake, ringPitch, seedCut, stepLathe } from "./motion";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const frame = (sig: Partial<VisualSignal>, trackSeq = 1, still = false, playing = true) => ({
  sig: { ...restSignal(), drive: 1, ...sig },
  dt: 1 / 60,
  playing,
  still,
  trackSeq,
});

describe("stepLathe", () => {
  it("kicks the screw and whips the swarf on a beat, then settles", () => {
    const m = createLatheMotion();
    stepLathe(m, frame({}));
    stepLathe(m, frame({ beat: 1, beatWeight: 0.8 }));
    expect(m.kickV).toBeGreaterThan(0);
    expect(m.whipV).toBeGreaterThan(0);
    expect(m.be).toBeGreaterThan(0);
    for (let i = 0; i < 240; i++) stepLathe(m, frame({}));
    expect(Math.abs(m.kick)).toBeLessThan(1e-3);
    expect(Math.abs(m.whip)).toBeLessThan(1e-3);
  });

  it("moves nothing under Calm or when paused", () => {
    for (const f of [frame({ beat: 1, beatWeight: 1, drive: 0 }), frame({ beat: 1, beatWeight: 1 }, 1, false, false)]) {
      const m = createLatheMotion();
      for (let i = 0; i < 30; i++) stepLathe(m, f);
      expect(m.kick).toBe(0);
      expect(m.whip).toBe(0);
      expect(m.curl).toBe(0);
      expect(m.be).toBe(0);
    }
  });

  it("steps the springs the same at 20 and 60 frames a second", () => {
    const a = createLatheMotion();
    const b = createLatheMotion();
    stepLathe(a, frame({ beat: 1 }));
    stepLathe(b, { ...frame({ beat: 1 }), dt: 0.05 });
    for (let i = 0; i < 2; i++) stepLathe(a, frame({}));
    expect(b.kick).toBeCloseTo(a.kick, 1);
  });

  it("clears the cut history on a new track and for a still", () => {
    const m = createLatheMotion();
    stepLathe(m, frame({}));
    cutRing(m, 10, 0.9);
    expect(ringPitch(m, 10)).toBeCloseTo(0.9, 6);
    stepLathe(m, frame({}, 2));
    expect(ringPitch(m, 10)).toBeCloseTo(0.3, 6);
    cutRing(m, 10, 0.9);
    stepLathe(m, frame({}, 2, true));
    expect(ringPitch(m, 10)).toBeCloseTo(0.3, 6);
  });
});

describe("cutRing", () => {
  it("keeps the wider pitch when a ring is cut again", () => {
    const m = createLatheMotion();
    cutRing(m, 3, 0.8);
    cutRing(m, 3, 0.4);
    expect(ringPitch(m, 3)).toBeCloseTo(0.8, 6);
    expect(cutPitch(1, 1.4)).toBe(1);
    expect(cutPitch(0, 0)).toBeCloseTo(0.2, 6);
  });
});

describe("seedCut", () => {
  it("cuts the same varied past every time, up to the given ring only", () => {
    const a = createLatheMotion();
    const b = createLatheMotion();
    seedCut(a, 600);
    seedCut(b, 600);
    expect(Array.from(a.cut)).toEqual(Array.from(b.cut));
    expect(a.seen[600]).toBe(1);
    expect(a.seen[601]).toBe(0);
    const cut = Array.from(a.cut.slice(0, 601));
    expect(Math.max(...cut) - Math.min(...cut)).toBeGreaterThan(0.3);
    expect(cut.reduce((x, y) => x + y, 0) / cut.length).toBeGreaterThan(0.6);
    expect(a.seen.length).toBe(CUT_BUCKETS);
  });
});

describe("readWake", () => {
  const loud = { bands: new Float32Array(24).fill(0.8) };

  it("carries the music out from the stylus while live and stays flat under Calm, paused and in a still", () => {
    const m = createLatheMotion();
    for (let i = 0; i < 120; i++) stepLathe(m, frame(loud));
    readWake(m, 1, true);
    expect(m.wakeAmp).toBeGreaterThan(0.1);
    expect(m.cutLevel).toBeGreaterThan(0.3);
    for (const f of [frame({ ...loud, drive: 0 }), frame(loud, 1, true)]) {
      const c = createLatheMotion();
      for (let i = 0; i < 120; i++) stepLathe(c, f);
      readWake(c, 1, false);
      expect(c.wakeAmp).toBe(0);
      expect(c.cutLevel).toBe(0);
    }
  });

  it("lets the drive die away once paused", () => {
    const m = createLatheMotion();
    for (let i = 0; i < 120; i++) stepLathe(m, frame(loud));
    for (let i = 0; i < 600; i++) stepLathe(m, frame(loud, 1, false, false));
    readWake(m, 1, true);
    expect(m.wakeAmp).toBeLessThan(0.02);
  });
});
