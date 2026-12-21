// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { columnTarget, createNixieMotion, nixieDigits, stepNixie } from "./motion";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const BANDS = Array.from({ length: 24 }, (_, i) => 0.2 + 0.02 * i);

const frame = (sig: Partial<VisualSignal>, trackSeq = 1, still = false) => ({
  sig: { ...restSignal(), drive: 1, ...sig },
  dt: 1 / 60,
  playing: true,
  still,
  trackSeq,
});

describe("stepNixie", () => {
  it("counts each beat and starts from zero on a new track", () => {
    const m = createNixieMotion();
    for (let i = 0; i < 5; i++) stepNixie(m, frame({ beat: 0.8 }), BANDS, 16);
    stepNixie(m, frame({}), BANDS, 16);
    expect(m.beats).toBe(5);
    stepNixie(m, frame({}, 2), BANDS, 16);
    expect(m.beats).toBe(0);
  });

  it("spins every digit through a surge and settles back", () => {
    const m = createNixieMotion();
    stepNixie(m, frame({ surge: 1 }), BANDS, 16);
    expect(m.roll).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) stepNixie(m, frame({}), BANDS, 16);
    expect(m.roll).toBe(0);
    expect(nixieDigits(m, 75).time).toEqual([1, -1, 1, 5]);
  });

  it("puts a still's columns on their targets with no count", () => {
    const m = createNixieMotion();
    stepNixie(m, frame({ beat: 1 }, 1, true), BANDS, 16);
    expect(m.beats).toBe(0);
    for (let i = 0; i < 16; i++) expect(m.col[i]).toBeCloseTo(columnTarget(BANDS, i, 16, true), 6);
  });
});

describe("nixieDigits", () => {
  it("reads m:ss of the position, 0:00 when nothing is loaded", () => {
    const m = createNixieMotion();
    expect(nixieDigits(m, null).time).toEqual([0, -1, 0, 0]);
    expect(nixieDigits(m, 125.7).time).toEqual([2, -1, 0, 5]);
    m.beats = 407;
    expect(nixieDigits(m, 0).beats).toEqual([4, 0, 7]);
  });
});
