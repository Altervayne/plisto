// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { beatShade, createKaleidoMotion, stepKaleido } from "./motion";
import { HALF } from "./window";

// -- Type Imports --
import type { KaleidoMotion, KaleidoSignal } from "./motion";

const sig = (loudness: number, beat = 0): KaleidoSignal => ({ bands: new Float32Array(24).fill(0.5), beat, drive: 1, level: 0.5, loudness });

function run(m: KaleidoMotion, s: KaleidoSignal, secs: number) {
  for (let t = 0; t < secs; t += 1 / 60) stepKaleido(m, s, 1 / 60);
}

describe("stepKaleido", () => {
  it("rests as the cover when quiet and folds fully when loud", () => {
    const quiet = createKaleidoMotion();
    run(quiet, sig(0.4), 2);
    expect(quiet.fold).toBe(0);
    const loud = createKaleidoMotion();
    run(loud, sig(0.95), 2);
    expect(loud.fold).toBeGreaterThan(0.99);
  });

  it("lets a beat in a quiet passage leave the mirrors alone", () => {
    const m = createKaleidoMotion();
    run(m, sig(0.4), 1);
    stepKaleido(m, sig(0.4, 1), 1 / 60);
    run(m, sig(0.4), 0.2);
    expect(m.fold).toBe(0);
  });

  it("pushes the fold on a loud beat and eases it back", () => {
    const m = createKaleidoMotion();
    run(m, sig(0.62), 3);
    const rest = m.fold;
    stepKaleido(m, sig(0.62, 1), 1 / 60);
    run(m, sig(0.62), 0.15);
    expect(m.fold).toBeGreaterThan(rest + 0.05);
    run(m, sig(0.62), 6);
    expect(m.fold).toBeCloseTo(rest, 2);
  });

  it("clicks every other ring by half a fold, the two halves taking turns", () => {
    const m = createKaleidoMotion();
    stepKaleido(m, sig(0.5, 1), 1 / 60);
    expect(m.to).toEqual([0, HALF, 0, -HALF]);
    stepKaleido(m, sig(0.5, 1), 1 / 60);
    expect(m.to).toEqual([HALF, HALF, -HALF, -HALF]);
  });

  it("dims the tile only for the beat's share of the fold, and boundedly", () => {
    const m = createKaleidoMotion();
    run(m, sig(0.62), 3);
    expect(m.fold).toBe(m.base);
    expect(beatShade(m, [0.3, 0.6])).toBe(0);
    stepKaleido(m, sig(0.62, 1), 1 / 60);
    run(m, sig(0.62), 0.1);
    const s = beatShade(m, [0.3, 0.6]);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(0.5);
    // A rosette darker than the cover: the push takes light away, so nothing is dimmed.
    expect(beatShade(m, [0.6, 0.3])).toBe(0);
    expect(beatShade({ fold: 1, base: 0 }, [0.01, 0.5, 1])).toBe(0.5);
  });

  it("keeps the fold on the loudness alone when no beat lands", () => {
    const m = createKaleidoMotion();
    run(m, sig(0.5), 1);
    run(m, sig(0.95), 2);
    run(m, sig(0.65), 3);
    expect(m.fold).toBe(m.base);
  });

  it("lands the first step on the signal", () => {
    const m = createKaleidoMotion();
    stepKaleido(m, sig(0.9), 1 / 60);
    expect(m.open).toBeCloseTo(4.4, 5);
    expect(m.fold).toBeCloseTo(1, 5);
  });
});
