// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { LIFT_MAX, blowCurve, cutPanel, inside, landBeat, settle, strike } from "./blow";
import { createFollower, stepFollower } from "../shared/concrete";
import { createLabSong } from "../../../../../dev/visualizerLab/labSong";
import { createBlowSong } from "./blowSong.test-helper";

// -- Type Imports --
import type { Pt } from "./blow";
import type { Frame } from "../kit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { Home } from "../shared/coverPlay";

const DT = 1 / 60;
const BAR = 2;
const PANEL: Home = { r: [0, 0, 320, 320], x: 0, y: 0, w: 320, h: 320, cx: 160, cy: 160, rad: 12 };

/** The highest lift and the farthest throw (px) in each bar of a song at Balanced, on a 320 px panel. */
function replay(bars: number, next: (dt: number) => VisualSignal): { lift: number[]; throw: number[] } {
  const fol = createFollower();
  const pieces = cutPanel();
  const hit: Pt = [0.5, 0.5];
  const lift = new Array<number>(bars).fill(0);
  const thr = new Array<number>(bars).fill(0);
  const n = Math.round((bars * BAR) / DT);
  for (let i = 0; i < n; i++) {
    const sig = next(DT);
    const f = { sig, dt: DT, playing: true, still: false } as unknown as Frame;
    stepFollower(fol, f, 5);
    const on = sig.drive > 0;
    landBeat(pieces, fol, sig.bassHit, on, PANEL, [], false, hit);
    settle(pieces, DT, PANEL, [], false, on && fol.cut > 0.5);
    const bar = Math.floor((i * DT) / BAR);
    for (const p of pieces) {
      lift[bar] = Math.max(lift[bar], p.z);
      thr[bar] = Math.max(thr[bar], Math.hypot(p.x, p.y));
    }
  }
  return { lift, throw: thr };
}

describe("cutPanel", () => {
  it("covers the unit panel once with pieces of mixed mass", () => {
    const pieces = cutPanel();
    expect(pieces.length).toBeGreaterThan(5);
    let hits = 0;
    for (let j = 0; j < 20; j++) {
      for (let i = 0; i < 20; i++) {
        const k = pieces.filter((p) => inside(p.poly, (i + 0.5) / 20, (j + 0.5) / 20)).length;
        expect(k).toBe(1);
        hits++;
      }
    }
    expect(hits).toBe(400);
    const masses = pieces.map((p) => p.m);
    expect(Math.max(...masses) / Math.min(...masses)).toBeGreaterThan(2);
  });
});

describe("blowCurve", () => {
  it("grows faster than the blow and eases off past the knee", () => {
    const a = blowCurve(160, 320);
    const b = blowCurve(320, 320);
    expect(b.up / a.up).toBeCloseTo(Math.pow(2, 1.8) * ((1 + Math.pow(0.1, 1.8)) / (1 + Math.pow(0.2, 1.8))), 6);
    expect(b.out / a.out).toBeGreaterThan(2);
    const far = blowCurve(320 * 20, 320);
    const farther = blowCurve(320 * 40, 320);
    expect(farther.up / far.up).toBeLessThan(1.3);
  });
});

describe("strike", () => {
  it("throws further from the corner without lifting higher", () => {
    const a = cutPanel();
    const b = cutPanel();
    strike(a, PANEL, [], 0.4, 0.4, 600, true, 1);
    strike(b, PANEL, [], 0.4, 0.4, 600, true, 1.7);
    for (let i = 0; i < a.length; i++) {
      expect(b[i].vz).toBeCloseTo(a[i].vz, 9);
      if (a[i].vx) expect(Math.abs(b[i].vx)).toBeGreaterThan(Math.abs(a[i].vx));
    }
  });
});

describe("lab song at Balanced", () => {
  const song = createLabSong(0, "balanced");
  const { lift, throw: thr } = replay(32, (dt) => song.step(dt).sig);
  const intro = lift.slice(0, 8);
  const drop = lift.slice(16, 32);

  it("only knocks the panel in the intro", () => {
    expect(Math.max(...intro)).toBeLessThanOrEqual(0.25);
    expect(Math.max(...thr.slice(0, 8))).toBeLessThanOrEqual(11);
  });

  it("lifts higher once the build starts", () => {
    expect(lift[8]).toBeGreaterThan(Math.max(...intro) * 4);
  });

  it("stands the slabs up at the drop, differing bar to bar", () => {
    expect(Math.min(...drop)).toBeGreaterThanOrEqual(1.3);
    expect(Math.max(...drop) - Math.min(...drop)).toBeGreaterThan(0.2);
    expect(Math.max(...drop)).toBeLessThanOrEqual(LIFT_MAX);
  });

  it("never throws a piece past a fifth of the panel", () => {
    expect(Math.max(...thr)).toBeLessThanOrEqual(320 * 0.2 + 1e-6);
  });
});

describe("tuning song at Balanced", () => {
  const song = createBlowSong();
  const { lift, throw: thr } = replay(28, (dt) => song.step(dt));
  const intro = lift.slice(0, 8);
  // The build's last bar is the gap before the drop.
  const build = lift.slice(8, 15);
  const drop = lift.slice(16, 28);

  it("only knocks the panel in the intro", () => {
    expect(Math.max(...intro)).toBeGreaterThanOrEqual(0.07);
    expect(Math.max(...intro)).toBeLessThanOrEqual(0.25);
    expect(Math.max(...thr.slice(1, 8))).toBeLessThanOrEqual(11);
  });

  it("lifts 0.25 to 0.55 through the build", () => {
    expect(Math.min(...build)).toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...build)).toBeLessThanOrEqual(0.55);
  });

  it("stands the slabs up 1.2 to 2.5 at the drop, differing bar to bar", () => {
    expect(drop.filter((v) => v >= 1.2 && v <= 2.5).length).toBeGreaterThanOrEqual(11);
    expect(Math.min(...drop)).toBeGreaterThanOrEqual(0.8);
    expect(Math.max(...drop)).toBeLessThanOrEqual(2.5);
    expect(Math.max(...drop) - Math.min(...drop)).toBeGreaterThan(0.8);
  });
});
