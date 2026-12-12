// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { ORBIT_ECC, orbitKick, orbitPoint, wakeStep, wakeThin } from "./orbit";
import { orbitRate } from "./motion";

describe("orbitKick", () => {
  const list = [{ t: 10, a: 1 }];

  it("is zero before the beat and once it has died away", () => {
    expect(orbitKick(list, 9.9, 0)).toBe(0);
    expect(orbitKick(list, 11.3, 0)).toBe(0);
  });

  it("rises after the beat and decays", () => {
    const early = orbitKick(list, 10.05, 0);
    expect(early).toBeGreaterThan(0.3);
    expect(orbitKick(list, 10.6, 0)).toBeLessThan(early);
  });

  it("reaches a bar later by its delay", () => {
    expect(orbitKick(list, 10.1, 0.2)).toBe(0);
    expect(orbitKick(list, 10.35, 0.2)).toBeGreaterThan(0);
  });
});

describe("orbitPoint", () => {
  const frame = { cx: 100, cy: 100, a: 200, tq: 1, cw: 1, sw: 0 };
  const out = [0, 0, 0, 0];

  it("passes the cover at the near distance and clears it at the far one", () => {
    orbitPoint(frame, 0, 0, out);
    expect(out[0] - 100).toBeCloseTo(200 * (1 - ORBIT_ECC), 5);
    orbitPoint(frame, Math.PI, 0, out);
    expect(100 - out[0]).toBeCloseTo(200 * (1 + ORBIT_ECC), 5);
  });

  it("moves a kicked bar outward along its radius", () => {
    orbitPoint(frame, 1, 0, out);
    const rest = Math.hypot(out[0] - 100, out[1] - 100);
    orbitPoint(frame, 1, 1, out);
    expect(Math.hypot(out[0] - 100, out[1] - 100)).toBeCloseTo(rest * 1.085, 5);
  });
});

describe("orbitRate", () => {
  it("keeps Kepler's third law against the innermost orbit", () => {
    expect(orbitRate(0.95, 0.95)).toBe(1);
    expect(orbitRate(1.9, 0.95)).toBeCloseTo(Math.pow(0.5, 1.5), 8);
  });
});

describe("wake", () => {
  it("is longer on a beat and thinner by as much, so the beat adds no light", () => {
    const rest = wakeStep(1, 0.5, 0) * wakeThin(0.5, 0);
    for (const env of [0.4, 1, 1.4]) {
      expect(wakeStep(1, 0.5, env)).toBeGreaterThan(wakeStep(1, 0.5, 0));
      expect(wakeThin(0.5, env)).toBeLessThan(1);
      expect(wakeStep(1, 0.5, env) * wakeThin(0.5, env)).toBeCloseTo(rest, 10);
    }
  });
});
