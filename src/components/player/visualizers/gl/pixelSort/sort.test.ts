// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { SORT_SIZE, createSortState, keySort, stepSort } from "./sort";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { PixelSort } from "./sort";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const N = SORT_SIZE;
const DT = 1 / 60;

/** A seeded LCG in 0..1. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A keyed sort on a noisy cover: random luma, no lettering. */
function keyed(seed: number): PixelSort {
  const r = lcg(seed);
  const s = createSortState();
  keySort(s, Float32Array.from({ length: N * N }, r), new Float32Array(N * N));
  return s;
}

function signal(r: () => number, drive: number, loudness: number): VisualSignal {
  const sig = restSignal();
  sig.bands = Float32Array.from({ length: 24 }, r);
  sig.drive = drive;
  sig.loudness = loudness;
  sig.beat = drive > 0 && r() < 0.05 ? 0.4 + r() : 0;
  return sig;
}

const displaced = (s: PixelSort) => s.perm.reduce((n, src, i) => n + (src !== i % N ? 1 : 0), 0);

describe("pixel sort", () => {
  it("keeps the cover whole under Calm, however the bands move", () => {
    const s = keyed(3);
    const r = lcg(9);
    for (let i = 0; i < 300; i++) stepSort(s, signal(r, 0, 0.5), true, i * DT, DT);
    expect(displaced(s)).toBe(0);
  });

  it("sorts on a loud passage and sorts back to the cover once it falls quiet", () => {
    const s = keyed(5);
    const r = lcg(11);
    for (let i = 0; i < 240; i++) stepSort(s, signal(r, 1.6, 0.92), true, i * DT, DT);
    expect(displaced(s)).toBeGreaterThan(N * N * 0.05);
    for (let i = 240; i < 240 + 900; i++) stepSort(s, signal(r, 1.6, 0.1), true, i * DT, DT);
    expect(displaced(s)).toBe(0);
  });

  it("starts nothing from a beat while paused", () => {
    const s = keyed(7);
    const sig = signal(lcg(2), 1.6, 0.9);
    sig.beat = 1;
    stepSort(s, sig, false, 0, DT);
    expect(s.head).toBe(-1);
  });
});
