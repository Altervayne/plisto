// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { COLS } from "./layout";
import { barRow, createRollMotion, punched, rowBase, stepRoll, sustainAt } from "./motion";
import { analogBands } from "../shared/analog";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const LOUD = Float32Array.from({ length: 24 }, (_, i) => (i % 3 === 0 ? 0.9 : 0.1));
const ROW = 5;
const want = Array.from(LOUD, (_, k) => (punched(LOUD, k) ? 1 : 0));
const SHOWN = 80;

const frame = (sig: Partial<VisualSignal>, o: { trackSeq?: number; still?: boolean; playing?: boolean } = {}) => ({
  sig: { ...restSignal(), drive: 1, ...sig },
  dt: 1 / 60,
  playing: o.playing ?? true,
  still: o.still ?? false,
  trackSeq: o.trackSeq ?? 1,
});

const rowHoles = (m: ReturnType<typeof createRollMotion>, r: number) => Array.from(m.holes.slice(rowBase(r), rowBase(r) + COLS));

describe("stepRoll", () => {
  it("punches a still from a fixed passage: chains of holes, sustain slots, pressed keys, the same every time", () => {
    const still = (bands: Float32Array) => {
      const m = createRollMotion();
      stepRoll(m, frame({ bands }, { still: true }), bands, 48, ROW, SHOWN);
      return m;
    };
    const m = still(LOUD);
    const now = Math.floor(m.off / ROW);
    let holes = 0;
    let chained = 0;
    let slots = 0;
    for (let r = now - SHOWN; r < now; r++) {
      const row = rowHoles(m, r);
      const above = rowHoles(m, r + 1);
      holes += row.reduce((a, v) => a + v, 0);
      chained += row.reduce((a, v, k) => a + (v && above[k] ? 1 : 0), 0);
      if (sustainAt(m, r)) slots++;
    }
    expect(holes).toBeGreaterThan(SHOWN * 3);
    expect(chained).toBeGreaterThan(holes / 2);
    expect(slots).toBeGreaterThan(0);
    expect(Array.from(m.key).some((v) => v === 1)).toBe(true);
    const again = still(new Float32Array(24));
    expect(again.off).toBe(m.off);
    expect(Array.from(again.holes)).toEqual(Array.from(m.holes));
    expect(Array.from(again.key)).toEqual(Array.from(m.key));
  });

  it("punches the sustain slot on a beat and stops the paper when paused", () => {
    const m = createRollMotion();
    stepRoll(m, frame({}), LOUD, 48, ROW, SHOWN);
    let hit = false;
    for (let i = 0; i < 30; i++) {
      stepRoll(m, frame({ beat: i === 0 ? 1 : 0, beatWeight: i < 12 ? 1 : 0 }), LOUD, 48, ROW, SHOWN);
      hit = hit || sustainAt(m, barRow(m, ROW));
    }
    expect(hit).toBe(true);
    const off = m.off;
    stepRoll(m, frame({}, { playing: false }), LOUD, 48, ROW, SHOWN);
    expect(m.off).toBe(off);
  });

  it("punches the same rows under Calm whatever the live bands do", () => {
    const run = (bands: Float32Array) => {
      const m = createRollMotion();
      for (let i = 0; i < 240; i++) {
        const sig = { ...restSignal(), drive: 0, loudness: 0.9, bands };
        stepRoll(m, { sig, dt: 1 / 60, playing: true, still: false, trackSeq: 1 }, analogBands(sig), 48, ROW, SHOWN);
      }
      return { holes: Array.from(m.holes.slice(0, 400 * (COLS + 1))), key: Array.from(m.key) };
    };
    expect(run(LOUD)).toEqual(run(LOUD.map((v) => 1 - v)));
  });

  it("lands a new track on the signal", () => {
    const m = createRollMotion();
    const quiet = new Array(24).fill(0);
    for (let i = 0; i < 60; i++) stepRoll(m, frame({}), quiet, 48, ROW, SHOWN);
    stepRoll(m, frame({}, { trackSeq: 2 }), LOUD, 48, ROW, SHOWN);
    expect(rowHoles(m, barRow(m, ROW))).toEqual(want);
  });
});
