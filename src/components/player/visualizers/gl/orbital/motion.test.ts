// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createOrbitalMotion, resetOrbitalLayout, stepOrbital } from "./motion";
import { fitGeometry } from "../renderer";
import { mockStage } from "../shared/mockStage";
import { LAB_LAYOUTS, isAmbientLayout } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { OrbitalSignal } from "./motion";
import type { Geometry } from "../kit";
import type { LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function stageOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
}

const sig = (beat = 0, loudness = 0.5): OrbitalSignal => ({ beat, beatWeight: 0, loudness });

function run(m: ReturnType<typeof createOrbitalMotion>, st: ReturnType<typeof stageOf>, s: OrbitalSignal, secs: number) {
  for (let t = 0; t < secs; t += 1 / 60) stepOrbital(m, s, st, 1 / 60, t);
}

describe("stepOrbital", () => {
  it("tilts the orbits on the open stage so the outer one clears the top", () => {
    const m = createOrbitalMotion();
    stepOrbital(m, sig(), stageOf("ambient"), 1 / 60, 0);
    expect(m.tilt).toBeGreaterThanOrEqual(0.6);
    expect(m.tilt).toBeLessThan(1);
  });

  it("keeps the orbits face on inside the hero column", () => {
    const m = createOrbitalMotion();
    stepOrbital(m, sig(), stageOf("player"), 1 / 60, 0);
    expect(m.tilt).toBe(1);
  });

  it("lays the far end and the tilt out on its first step, and again after a reset", () => {
    const m = createOrbitalMotion();
    const st = stageOf("player");
    expect(m.apo).toBeNull();
    stepOrbital(m, sig(), st, 0, 0);
    expect(m.apo).not.toBeNull();
    resetOrbitalLayout(m);
    expect(m.apo).toBeNull();
    expect(m.tilt).toBeNull();
  });

  it("turns faster on a beat, and the inner orbit faster than the outer", () => {
    const st = stageOf("player");
    const still = createOrbitalMotion();
    const kicked = createOrbitalMotion();
    run(still, st, sig(0), 0.5);
    run(kicked, st, sig(1), 0.5);
    expect(kicked.ph[0]).toBeGreaterThan(still.ph[0]);
    expect(still.ph[0]).toBeGreaterThan(still.ph[2]);
  });

  it("keeps the last four beats", () => {
    const m = createOrbitalMotion();
    const st = stageOf("player");
    for (let i = 0; i < 6; i++) stepOrbital(m, sig(1), st, 1 / 60, i);
    expect(m.beats).toHaveLength(4);
  });
});
