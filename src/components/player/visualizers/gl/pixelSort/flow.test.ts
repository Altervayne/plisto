// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { FIRE_CROSS, createFlow, fired, shown, stepFlow } from "./flow";
import { WAVE_SHARE } from "./layout";
import { createSortState, stepSort } from "./sort";
import { restSignal } from "../../../../../state/player/visualSignal";

const DT = 1 / 60;

/** Runs the tile's sort and the network together for `sec` seconds, a beat every half second. */
function play(sec: number, drive: number, loudness: number, playing = true, at = { flow: createFlow(), sort: createSortState() }) {
  let fires = 0;
  for (let i = 0; i < sec * 60; i++) {
    const sig = restSignal();
    sig.drive = drive;
    sig.loudness = loudness;
    sig.beat = drive > 0 && i % 30 === 10 ? 1 : 0;
    const { level } = stepSort(at.sort, sig, playing, i * DT, DT);
    const n = at.flow.fires.filter((q) => q.age === 0).length;
    stepFlow(at.flow, at.sort, sig, playing, level, DT);
    fires += at.flow.fires.filter((q) => q.age === DT).length - n;
  }
  return { ...at, fires };
}

describe("the flow through the network", () => {
  it("stands still under Calm and while paused, whatever the loudness and the beats", () => {
    const rest = createFlow();
    expect(play(3, 0, 0.9).flow).toEqual(rest);
    expect(play(3, 1.6, 0.9, false).flow).toEqual(rest);
  });

  it("carries more and runs faster on loud music, and fires once a beat", () => {
    const quiet = play(4, 1.6, 0.25);
    const loud = play(4, 1.6, 0.9);
    expect(loud.flow.fill).toBeGreaterThan(quiet.flow.fill * 2);
    expect(loud.flow.dist).toBeGreaterThan(quiet.flow.dist * 1.5);
    expect(loud.fires).toBe(8);
  });

  it("passes fewer than three waves a second at the loudest, with three beats a second and a surge", () => {
    const flow = createFlow();
    const sort = createSortState();
    const at: number[] = [];
    for (let i = 0; i < 480; i++) {
      const sig = { ...restSignal(), drive: 1.6, loudness: 1, beat: i % 20 === 0 ? 1.6 : 0, surge: i === 240 ? 1.6 : 0 };
      const { level } = stepSort(sort, sig, true, i * DT, DT);
      stepFlow(flow, sort, sig, true, level, DT);
      at.push(flow.dist / WAVE_SHARE);
    }
    for (let i = 60; i < at.length; i++) expect(at[i] - at[i - 60]).toBeLessThan(3);
  });

  it("empties on a cut", () => {
    const at = play(4, 1.6, 0.9);
    const sig = { ...restSignal(), drive: 1.6, loudness: 0.1, cut: 1 };
    for (let i = 0; i < 30; i++) {
      const { level } = stepSort(at.sort, sig, true, i * DT, DT);
      stepFlow(at.flow, at.sort, { ...sig, cut: i ? 0 : 1 }, true, level, DT);
      sig.cut = 0;
    }
    expect(at.flow.fill).toBeLessThan(0.2);
  });

  it("sweeps the way the head goes and is dark ahead of the front", () => {
    const q = { age: FIRE_CROSS / 2, dir: 1, amp: 1 };
    expect(fired(q, 0.5)).toBeCloseTo(1);
    expect(fired(q, 0.7)).toBe(0);
    expect(fired({ ...q, dir: -1 }, 0.3)).toBe(0);
  });

  it("lets values join one by one", () => {
    expect(shown(0, 0)).toBe(0);
    expect(shown(0.3, 0.8)).toBe(0);
    expect(shown(1, 1)).toBe(1);
  });
});
