// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createDeskMotion, stepDesk } from "./motion";
import { analogBands } from "../shared/analog";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const BIS = [0, 4.6, 9.2, 13.8, 18.4, 23];

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function noisy(r: () => number, drive: number): VisualSignal {
  const sig = restSignal();
  sig.bands = Float32Array.from({ length: 24 }, r);
  sig.drive = drive;
  sig.loudness = 0.6;
  if (drive > 0) {
    sig.beat = r() < 0.1 ? r() : 0;
    sig.beatWeight = r();
    sig.bassHit = r();
  }
  return sig;
}

const frame = (sig: VisualSignal, o: Partial<{ playing: boolean; still: boolean; trackSeq: number }> = {}) => ({
  sig,
  dt: 1 / 60,
  playing: true,
  still: false,
  trackSeq: 0,
  ...o,
});

function run(seed: number, drive: number, frames = 240) {
  const m = createDeskMotion(BIS.length);
  const r = lcg(seed);
  for (let i = 0; i < frames; i++) {
    const sig = noisy(r, drive);
    stepDesk(m, frame(sig), analogBands(sig), BIS);
  }
  return m;
}

describe("stepDesk", () => {
  it("under Calm gives the same desk whatever the bands", () => {
    const a = run(3, 0);
    const b = run(91, 0);
    expect(Array.from(b.fad)).toEqual(Array.from(a.fad));
    expect(Array.from(b.lev)).toEqual(Array.from(a.lev));
    expect(b.kick).toBe(0);
    expect(b.beat.env).toBe(0);
  });

  it("moves the faders with the bands at Balanced", () => {
    const a = run(3, 1);
    const b = run(91, 1);
    expect(Array.from(b.fad)).not.toEqual(Array.from(a.fad));
  });

  it("parks the faders when paused", () => {
    const m = run(5, 1);
    const sig = restSignal();
    for (let i = 0; i < 600; i++) stepDesk(m, frame(sig, { playing: false }), analogBands(sig), BIS);
    for (const v of m.fad) expect(v).toBeCloseTo(0.3, 3);
  });

  it("draws a still from fresh state and clears the history on a new track", () => {
    const m = run(7, 1);
    const sig = restSignal();
    stepDesk(m, frame(sig, { still: true }), analogBands(sig), BIS);
    const fresh = createDeskMotion(BIS.length);
    stepDesk(fresh, frame(sig, { still: true }), analogBands(sig), BIS);
    expect(Array.from(m.fad)).toEqual(Array.from(fresh.fad));
    expect(Array.from(m.avg)).toEqual(Array.from(fresh.avg));
    expect(m.kick).toBe(0);

    const t = run(7, 1);
    stepDesk(t, frame(sig, { trackSeq: 1 }), analogBands(sig), BIS);
    expect(t.kick).toBe(0);
    for (const v of t.avg) expect(v).toBeCloseTo(0.45, 1);
  });
});
