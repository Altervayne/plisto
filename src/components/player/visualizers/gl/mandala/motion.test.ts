// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { RINGS } from "./figure";
import { createMandalaMotion, ringShown, stepMandala } from "./motion";

// -- Type Imports --
import type { MandalaMotion, MandalaSignal } from "./motion";

const sig = (loudness: number, beat = 0): MandalaSignal => ({ bands: new Float32Array(24).fill(0.5), beat, beatWeight: 0, level: 0.5, loudness });

const laid = (m: MandalaMotion) => RINGS.filter((_, i) => ringShown(m, i) > 0.01).length;

function run(m: MandalaMotion, s: MandalaSignal, secs: number) {
  for (let t = 0; t < secs; t += 1 / 60) stepMandala(m, s, 1 / 60);
}

describe("stepMandala", () => {
  it("lays three or four rings in a quiet passage and all eight in a loud one", () => {
    const quiet = createMandalaMotion();
    run(quiet, sig(0.15), 1);
    expect(laid(quiet)).toBeGreaterThanOrEqual(3);
    expect(laid(quiet)).toBeLessThanOrEqual(4);
    const loud = createMandalaMotion();
    run(loud, sig(0.95), 1);
    expect(laid(loud)).toBe(8);
    expect(ringShown(loud, 7)).toBe(1);
  });

  it("follows the loudness as it rises, not at once", () => {
    const m = createMandalaMotion();
    run(m, sig(0.1), 2);
    const before = laid(m);
    stepMandala(m, sig(1), 1 / 60);
    expect(laid(m)).toBe(before);
    run(m, sig(1), 4);
    expect(laid(m)).toBe(8);
  });

  it("lands on the signal on its first step, so a still shows the ring count", () => {
    const m = createMandalaMotion();
    stepMandala(m, sig(1), 0);
    expect(laid(m)).toBe(8);
  });

  it("clicks every other ring on a beat, the two halves taking turns", () => {
    const m = createMandalaMotion();
    stepMandala(m, sig(0.5, 1), 1 / 60);
    const first = m.to.map((v) => v !== 0);
    expect(first.filter(Boolean)).toHaveLength(RINGS.length / 2);
    stepMandala(m, sig(0.5, 1), 1 / 60);
    expect(m.to.every((v) => v !== 0)).toBe(true);
  });
});
