// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { fracture, planHubs } from "./fracture";
import { SHOCK_SPEED, openness, poseOf, runShocks, sendShock, stepSlabs, weigh } from "./slabs";
import { grow, rng } from "../shared/concrete";

// -- Type Imports --
import type { Shock } from "./slabs";
import type { VisRect } from "../../../../../visRuntime/protocol";

const TILE: VisRect = [330, 90, 340, 340];
const KEEP = ([[290, 445, 420, 70], [170, 598, 660, 80]] as VisRect[]).map((q) => grow(q, 9));
const DT = 1 / 60;

function wall() {
  const plan = { w: 1000, h: 680, s: 1, tile: TILE, keep: KEEP, hubs: planHubs(1000, 680, TILE, KEEP, false) };
  const r = rng(1013);
  return weigh(fracture(plan, r), plan, KEEP, r);
}
const fol = { lev: new Float32Array(24).fill(0.6) };
const shift = (slabs: ReturnType<typeof wall>) => slabs.reduce((a, b) => a + Math.hypot(poseOf(b, 1).x, poseOf(b, 1).y), 0);

describe("the opening", () => {
  it("has fallen slabs from the start and none of them under words", () => {
    const slabs = wall();
    expect(slabs.some((b) => b.gone)).toBe(true);
    expect(slabs.some((b) => b.held)).toBe(true);
    expect(slabs.some((b) => b.gone && b.held)).toBe(false);
  });

  it("opens with the loudness and settles back", () => {
    const slabs = wall();
    stepSlabs(slabs, fol, openness(0.25, 0.1), DT, true);
    const quiet = shift(slabs);
    for (let i = 0; i < 360; i++) stepSlabs(slabs, fol, openness(0.9, 0.5), DT, false);
    const loud = shift(slabs);
    expect(loud).toBeGreaterThan(quiet * 5 + 200);
    for (let i = 0; i < 1200; i++) stepSlabs(slabs, fol, openness(0.25, 0.1), DT, false);
    expect(shift(slabs)).toBeLessThan(quiet + loud * 0.05);
  });

  it("never moves the slabs the words lie on", () => {
    const slabs = wall();
    stepSlabs(slabs, fol, 1, DT, true);
    for (const b of slabs.filter((q) => q.held)) expect(poseOf(b, 1)).toMatchObject({ x: 0, y: 0, a: 0, z: 0 });
  });
});

describe("the shock", () => {
  it("reaches a slab after the time its distance takes, weaker with mass", () => {
    const slabs = wall();
    const shocks: Shock[] = [];
    sendShock(shocks, 500, 260, 1);
    const at = new Map<(typeof slabs)[number], number>();
    for (let i = 1; i <= 120; i++) for (const { slab } of runShocks(slabs, shocks, DT, 1)) at.set(slab, i * DT);
    const live = slabs.filter((b) => !b.gone);
    expect(at.size).toBe(live.length);
    for (const b of live) {
      const due = Math.hypot(b.c[0] - 500, b.c[1] - 260) / SHOCK_SPEED;
      expect(at.get(b)! - due).toBeGreaterThanOrEqual(-1e-9);
      expect(at.get(b)! - due).toBeLessThanOrEqual(DT + 1e-9);
    }
  });

  it("rings out within a second and a half", () => {
    const slabs = wall();
    const shocks: Shock[] = [];
    sendShock(shocks, 500, 260, 1.3);
    let most = 0;
    for (let i = 0; i < 180; i++) {
      runShocks(slabs, shocks, DT, 1);
      stepSlabs(slabs, fol, 0, DT, false);
      for (const b of slabs) most = Math.max(most, b.z);
    }
    expect(most).toBeGreaterThan(0.3);
    expect(Math.max(...slabs.map((b) => Math.abs(b.z)))).toBeLessThan(0.02);
  });
});
