// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { MIRRORS, createScope, fieldFor, isEyepiece, mirrorLines, mirrorsFor, stepScope } from "./scope";

// -- Utils Imports --
import { LAB_LAYOUTS } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { KaleidoSignal } from "./motion";
import type { LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import type { VisRect } from "../../../../../visRuntime/protocol";

const sig = (loudness: number, beat = 0): KaleidoSignal => ({ bands: new Float32Array(24).fill(0.4), beat, drive: 1, level: 0.5, loudness });

function geoOf(id: LabLayoutId) {
  const l = LAB_LAYOUTS[id];
  const mask = l.mask as VisRect | null;
  return {
    w: l.width,
    h: l.height,
    geo: { place: l.place, tile: (l.tile ?? l.cover) as VisRect, hush: l.hush as VisRect[], avoid: [], controls: l.controls.map((c) => ({ role: c.role, rect: c.rect })), floor: l.floor, mask },
  };
}

describe("isEyepiece", () => {
  it("takes the corner tile and leaves the centred cover", () => {
    const small = (["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"] as const).filter((id) => {
      const { geo, h } = geoOf(id);
      return isEyepiece(geo, h);
    });
    expect(small).toEqual(["player-corner", "ambient-corner", "ambient-anchor"]);
  });
});

describe("fieldFor", () => {
  it.each(["player-corner", "ambient-corner", "ambient-anchor"] as const)("keeps the rosette clear of the words and the foot in %s", (id) => {
    const { geo, w, h } = geoOf(id);
    const f = fieldFor(geo, w, h);
    expect(f.a).toBeGreaterThan(180);
    expect(f.y + f.a).toBeLessThanOrEqual(f.floor);
    for (const q of [geo.tile, ...geo.hush]) {
      const d = Math.hypot(Math.max(q[0] - f.x, 0, f.x - q[0] - q[2]), Math.max(q[1] - f.y, 0, f.y - q[1] - q[3]));
      expect(d).toBeGreaterThanOrEqual(f.a);
    }
  });
});

describe("stepScope", () => {
  it("brings the inner mirrors in with loudness", () => {
    expect(mirrorsFor(0.2)).toBe(1);
    expect(mirrorsFor(0.9)).toBe(MIRRORS);
    const quiet = createScope();
    stepScope(quiet, sig(0.2), 1 / 60);
    const lines = mirrorLines(quiet, new Float32Array(MIRRORS * 3));
    // Only the first stands inside the chamber, whose farthest corner is 1.155 out.
    expect(lines[2]).toBeLessThan(1);
    expect([lines[8], lines[11], lines[14]].every((d) => d > 1.155)).toBe(true);
  });

  it("swings to the next figure on a beat and has settled on it a quarter of a second later", () => {
    const m = createScope();
    stepScope(m, sig(0.9), 1 / 60);
    const from = m.ang[0];
    stepScope(m, sig(0.9, 1), 1 / 60);
    for (let i = 0; i < 6; i++) stepScope(m, sig(0.9), 1 / 60);
    const near = m.ang[0];
    for (let i = 0; i < 60; i++) stepScope(m, sig(0.9), 1 / 60);
    expect(Math.abs(near - from)).toBeGreaterThan(0.7 * Math.abs(m.ang[0] - from));
    const rest = m.ang[0];
    stepScope(m, sig(0.9), 1 / 60);
    expect(m.ang[0]).toBeCloseTo(rest, 4);
  });

  it("holds its figure without a beat and stays steady on long frames", () => {
    const m = createScope();
    for (let i = 0; i < 200; i++) stepScope(m, sig(0.6), 0.05);
    expect(m.figure).toBe(0);
    stepScope(m, sig(0.6, 1), 0.05);
    for (let i = 0; i < 40; i++) stepScope(m, sig(0.6), 0.05);
    expect(m.ang.every((a) => Math.abs(a) < 2.5)).toBe(true);
  });
});
