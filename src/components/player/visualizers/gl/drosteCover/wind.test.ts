// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { WIND_MAX, WIND_REST, createDrosteState, stepDroste } from "./wind";
import type { DrosteInput, DrosteState } from "./wind";

const DT = 1 / 60;

const quietInput = (over: Partial<DrosteInput> = {}): DrosteInput => ({
  dt: DT,
  on: true,
  beat: 0,
  beatWeight: 0,
  level: 0.9,
  loudness: 0.85,
  surge: 0,
  cut: 0,
  ...over,
});

/** Runs `secs` of frames and returns the times (s) at which `wound` flipped, each with its new value. */
function run(st: DrosteState, secs: number, at: (t: number) => Partial<DrosteInput>, t0 = 0): [number, boolean][] {
  const flips: [number, boolean][] = [];
  const n = Math.round(secs / DT);
  for (let i = 0; i < n; i++) {
    const t = t0 + i * DT;
    const was = st.wound;
    stepDroste(st, quietInput(at(t)));
    if (st.wound !== was) flips.push([t, st.wound]);
  }
  return flips;
}

describe("stepDroste", () => {
  it("winds on loud music, holds at most the cap, then rests flat before winding again", () => {
    const st = createDrosteState();
    const flips = run(st, 40, () => ({}));
    expect(flips[0]).toEqual([0, true]);
    const off = flips[1];
    expect(off[1]).toBe(false);
    expect(off[0]).toBeGreaterThan(WIND_MAX - 0.05);
    expect(off[0]).toBeLessThan(WIND_MAX + 0.05);
    const again = flips[2];
    expect(again[1]).toBe(true);
    expect(again[0] - off[0]).toBeGreaterThan(WIND_REST - 0.05);
    expect(again[0] - off[0]).toBeLessThan(WIND_REST + 0.05);
  });

  it("keeps a wind through the gap between the thresholds and drops it below the lower one", () => {
    const st = createDrosteState();
    run(st, 1, () => ({ loudness: 0.85 }));
    expect(st.wound).toBe(true);
    run(st, 2, () => ({ loudness: 0.7 }));
    expect(st.wound).toBe(true);
    run(st, 0.1, () => ({ loudness: 0.6 }));
    expect(st.wound).toBe(false);
  });

  it("does not wind in the gap from flat", () => {
    const st = createDrosteState();
    run(st, 5, () => ({ loudness: 0.75 }));
    expect(st.wound).toBe(false);
    expect(st.wind).toBe(0);
  });

  it("winds on a surge during the rest", () => {
    const st = createDrosteState();
    run(st, 10, () => ({}));
    expect(st.wound).toBe(false);
    expect(st.cool).toBeGreaterThan(0);
    stepDroste(st, quietInput({ surge: 1 }));
    expect(st.wound).toBe(true);
  });

  it("unwinds on a cut and settles on a whole level", () => {
    const st = createDrosteState();
    run(st, 4, (t) => ({ beat: Math.abs(t % 0.5) < DT / 2 ? 1 : 0, beatWeight: 0.8 }));
    expect(st.wind).toBeGreaterThan(0.9);
    stepDroste(st, quietInput({ cut: 1 }));
    expect(st.wound).toBe(false);
    run(st, 8, () => ({ on: false, loudness: 0.5 }));
    expect(st.wind).toBe(0);
    expect(Math.abs(st.flow - Math.round(st.flow))).toBeLessThan(0.01);
  });

  it("goes deeper without a stop while flat, and a beat only ever pushes it further in", () => {
    const st = createDrosteState();
    run(st, 6, () => ({ loudness: 0.5 }));
    expect(st.wound).toBe(false);
    const before = st.flow;
    expect(before).toBeGreaterThan(0.8);
    let last = st.flow;
    for (let i = 0; i < 240; i++) {
      stepDroste(st, quietInput({ loudness: 0.5, beat: i % 30 === 0 ? 1 : 0, beatWeight: 0.8 }));
      expect(st.flow).toBeGreaterThanOrEqual(last);
      last = st.flow;
    }
    expect(st.flow - before).toBeGreaterThan(1);
  });

  it("stays flat without a gain, whatever the music", () => {
    const st = createDrosteState();
    run(st, 20, (t) => ({ on: false, loudness: 1, surge: t < DT ? 1 : 0, beat: 1, beatWeight: 1 }));
    expect(st.wound).toBe(false);
    expect(st.wind).toBe(0);
    expect(st.flow).toBe(0);
    expect(st.flat).toBe(0);
    expect(st.warm).toBeGreaterThan(0.95);
  });
});
