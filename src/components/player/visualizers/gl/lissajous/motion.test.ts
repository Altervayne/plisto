// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { CROSSFADE, HOLD, newMotion, spreadOf, stepMotion } from "./motion";
import { FIGURES } from "./fit";
import { STRANDS, strandGain } from "./ribbon";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const dt = 1 / 60;
const sig = (over: Partial<VisualSignal> = {}): VisualSignal => ({ ...restSignal(), drive: 1, ...over });

function run(m: ReturnType<typeof newMotion>, frames: number, at: (i: number) => VisualSignal, playing = true) {
  for (let i = 0; i < frames; i++) {
    const s = at(i);
    stepMotion(m, s, playing && s.drive > 0, playing, dt);
  }
}

describe("the figure", () => {
  it("jumps to the densest on a surge and crossfades over the fade time", () => {
    const m = newMotion();
    run(m, 1, () => sig({ surge: 1, loudness: 0.3 }));
    expect(m.cur).toBe(FIGURES.length - 1);
    expect(m.prev).toBe(1);
    expect(m.fade).toBeLessThan(0.05);
    run(m, Math.ceil(CROSSFADE / dt) + 1, () => sig({ loudness: 0.3 }));
    expect(m.fade).toBe(1);
  });

  it("falls to the simplest on a cut", () => {
    const m = newMotion();
    run(m, 1, () => sig({ cut: 1, loudness: 0.8 }));
    expect(m.cur).toBe(0);
  });

  it("changes figure only after the hold when the loudness drifts, and not mid-fade", () => {
    const m = newMotion();
    run(m, Math.floor((HOLD - 1) / dt), () => sig({ loudness: 1 }));
    expect(m.cur).toBe(1);
    run(m, Math.ceil(2 / dt), () => sig({ loudness: 1 }));
    expect(m.cur).toBe(FIGURES.length - 1);
    const to = m.cur;
    run(m, 5, () => sig({ cut: 1, loudness: 1 }));
    expect(m.cur).toBe(to);
  });

  it("ignores a surge under Calm or when paused", () => {
    const calm = newMotion();
    run(calm, 5, () => sig({ drive: 0, surge: 1 }));
    expect(calm.cur).toBe(1);
    const paused = newMotion();
    run(paused, 5, () => sig({ surge: 1 }), false);
    expect(paused.cur).toBe(1);
  });
});

describe("the beat", () => {
  it("rolls the ribbon on and swells it, then settles", () => {
    const m = newMotion();
    run(m, 1, (i) => sig({ beat: i === 0 ? 1 : 0 }));
    expect(m.rollTo).toBeCloseTo(0.42);
    expect(spreadOf(m, sig())).toBeGreaterThan(spreadOf(newMotion(), sig()));
    run(m, 90, () => sig());
    expect(m.roll).toBeCloseTo(m.rollTo, 2);
    expect(m.punch).toBeLessThan(0.05);
  });

  it("rolls nothing under Calm", () => {
    const m = newMotion();
    run(m, 1, () => sig({ drive: 0, beat: 1 }));
    expect(m.rollTo).toBe(0);
  });
});

describe("the light", () => {
  // The bands only share the light out: scaled up or down, the strands' mean share stays on the level's curve.
  it("keeps the light the bands share out on the level, whatever the bands", () => {
    for (const level of [0.2, 0.6, 1]) {
      const lit = (bands: Float32Array) => {
        const g = strandGain(bands, level);
        let mean = 0;
        for (let i = 0; i < STRANDS; i++) mean += bands[i] * g;
        return mean / STRANDS;
      };
      const soft = lit(new Float32Array(STRANDS).fill(0.2));
      const hard = lit(new Float32Array(STRANDS).fill(0.8));
      expect(hard).toBeCloseTo(soft, 6);
    }
  });
});
