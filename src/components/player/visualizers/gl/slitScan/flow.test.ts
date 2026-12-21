// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { HIST, MAX_ROWS, WAKE, createFlow, remembered, rowDelays, stepFlow, wakeRoom } from "./flow";
import { cornerInset } from "./rows";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Home } from "../shared/coverPlay";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const DT = 1 / 60;
const HOME: Home = { r: [400, 200, 300, 300], x: 400, y: 200, w: 300, h: 300, cx: 550, cy: 350, rad: 12 };

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function loud(beat: number): VisualSignal {
  return { ...restSignal(), bands: new Float32Array(24).fill(0.6), level: 0.8, loudness: 0.85, bass: 0.7, beat, beatWeight: beat ? 0.8 : 0, drive: 1 };
}

describe("stepFlow", () => {
  it("keeps every remembered step at home when nothing plays", () => {
    const f = createFlow();
    for (let i = 0; i < 200; i++) stepFlow(f, restSignal(), false, DT, HOME.w, [200, 200]);
    for (let d = 0; d < HIST - 2; d++) {
      expect(remembered(f, f.hx, d)).toBe(0);
      expect(remembered(f, f.hs, d)).toBe(1);
    }
  });

  it("pushes alternate sides and settles home", () => {
    const f = createFlow();
    stepFlow(f, loud(1), true, DT, HOME.w, [200, 200]);
    const first = Math.sign(f.v);
    for (let i = 0; i < 20; i++) stepFlow(f, loud(0), true, DT, HOME.w, [200, 200]);
    stepFlow(f, loud(1), true, DT, HOME.w, [200, 200]);
    expect(f.dir).toBe(1);
    expect(first).toBe(1);
    const quiet = { ...restSignal(), drive: 1 };
    for (let i = 0; i < 600; i++) stepFlow(f, quiet, false, DT, HOME.w, [200, 200]);
    expect(Math.abs(f.x)).toBeLessThan(0.01);
  });

  it("remembers the same time span at any frame rate", () => {
    const a = createFlow();
    const b = createFlow();
    const r = lcg(7);
    for (let i = 0; i < 120; i++) {
      const sig = loud(r() < 0.1 ? 1 : 0);
      stepFlow(a, sig, true, DT, HOME.w, [200, 200]);
      stepFlow(a, { ...sig, beat: 0 }, true, DT, HOME.w, [200, 200]);
      stepFlow(b, sig, true, DT * 2, HOME.w, [200, 200]);
    }
    expect(Math.abs(a.head - b.head)).toBeLessThanOrEqual(1);
  });
});

describe("wakeRoom", () => {
  it("holds the wider side to the narrower one", () => {
    const [l, r] = wakeRoom({ hush: [[740, 250, 200, 60]], avoid: [] }, HOME, 1600);
    expect(r).toBe(740 - 700 - 22);
    expect(l).toBeLessThanOrEqual(r * 1.5 + 30);
  });
});

describe("rowDelays", () => {
  it("lags the bass rows at the foot most and stays inside the history", () => {
    const bands = Float32Array.from({ length: 24 }, (_, i) => 1 - i / 23);
    const out = new Float32Array(MAX_ROWS);
    rowDelays(bands, 300, out, new Float32Array(MAX_ROWS));
    expect(out[299]).toBeGreaterThan(out[0]);
    for (let j = 0; j < 300; j++) expect(out[j]).toBeLessThanOrEqual(HIST - 2 - WAKE[WAKE.length - 1]);
    for (let j = 1; j < 300; j++) expect(Math.abs(out[j] - out[j - 1])).toBeLessThan(1);
  });
});

describe("cornerInset", () => {
  it("cuts only the corner rows, deepest at the edge", () => {
    expect(cornerInset(150, 300, 12)).toBe(0);
    expect(cornerInset(0.5, 300, 12)).toBeGreaterThan(cornerInset(6, 300, 12));
    expect(cornerInset(299.5, 300, 12)).toBeCloseTo(cornerInset(0.5, 300, 12));
  });
});
