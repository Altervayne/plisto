// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createRoll, reseed, stepRoll } from "./roll";
import { HOLES } from "./toy";
import { createTrail } from "./trail";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { Toy } from "./toy";

const T: Toy = { cx: 300, cy: 200, R: 180, r: 60, rack: null };
const beat = (b: number): VisualSignal => ({ ...restSignal(), beat: b, drive: 1 });

function fresh() {
  const R = createRoll();
  const tr = createTrail();
  reseed(R, T, tr);
  return { R, tr };
}

describe("stepRoll", () => {
  it("turns the wheel a notch within a few frames of a beat, on top of the roll", () => {
    const quiet = fresh();
    const hit = fresh();
    stepRoll(quiet.R, T, quiet.tr, restSignal(), true, true, 1 / 60);
    stepRoll(hit.R, T, hit.tr, beat(1), true, true, 1 / 60);
    for (let i = 0; i < 5; i++) {
      stepRoll(quiet.R, T, quiet.tr, restSignal(), true, true, 1 / 60);
      stepRoll(hit.R, T, hit.tr, restSignal(), true, true, 1 / 60);
    }
    expect(hit.R.th - quiet.R.th).toBeGreaterThan(0.025);
    expect(hit.R.notch).toBeLessThan(0.02);
  });

  it("owes no notch when the beat is not live", () => {
    const { R, tr } = fresh();
    stepRoll(R, T, tr, beat(1), false, true, 1 / 60);
    expect(R.notch).toBe(0);
    expect(R.marks).toHaveLength(0);
  });

  it("leaves a bead on each pen at a beat, the bass pen the largest", () => {
    const { R, tr } = fresh();
    stepRoll(R, T, tr, beat(1), true, true, 1 / 60);
    expect(R.marks.map((m) => m.j)).toEqual([0, 1, 2]);
    expect(R.marks[0].w).toBeGreaterThan(R.marks[1].w);
    expect(R.marks.every((m) => m.at === 0)).toBe(true);
  });

  it("keeps at most 120 beads, newest last", () => {
    const { R, tr } = fresh();
    for (let i = 0; i < 80; i++) stepRoll(R, T, tr, beat(1), true, true, 1 / 60);
    expect(R.marks).toHaveLength(120);
    expect(R.marks[119].at).toBeGreaterThan(R.marks[0].at);
  });

  it("rolls slowly when paused and flares the pens only on a beat", () => {
    const run = fresh();
    const pause = fresh();
    for (let i = 0; i < 60; i++) {
      stepRoll(run.R, T, run.tr, restSignal(), true, true, 1 / 60);
      stepRoll(pause.R, T, pause.tr, restSignal(), false, false, 1 / 60);
    }
    expect(pause.R.th).toBeCloseTo(run.R.th * 0.3, 6);
    expect(pause.R.flare).toBe(0);
  });

  it("slides each pen toward its hole with its band", () => {
    const { R, tr } = fresh();
    const loud = { ...restSignal(), bass: 1, mid: 0, high: 0 };
    for (let i = 0; i < 300; i++) stepRoll(R, T, tr, loud, true, true, 1 / 60);
    expect(R.hole[0]).toBeCloseTo(HOLES[0] * 1.1, 2);
    expect(R.hole[1]).toBeCloseTo(HOLES[1] * 0.8, 2);
  });

  it("steps a long frame in sub-steps and keeps the line's points fine", () => {
    const { R, tr } = fresh();
    const before = tr.count;
    stepRoll(R, T, tr, restSignal(), true, true, 5);
    expect(R.clock).toBeCloseTo(0.25, 6);
    expect(tr.count).toBeGreaterThanOrEqual(before);
  });
});

describe("reseed", () => {
  it("draws the line as the wheel would have left it at rest and drops the beads", () => {
    const { R, tr } = fresh();
    R.marks.push({ x: 1, y: 1, j: 0, at: 0, w: 1 });
    reseed(R, T, tr);
    expect(R.marks).toHaveLength(0);
    expect(tr.count).toBeGreaterThan(500);
    const newest = (tr.head + tr.born.length - 1) % tr.born.length;
    expect(tr.born[newest]).toBeCloseTo(R.clock, 6);
  });
});
