// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { FALL, createVoxelMotion, restartVoxel, stepVoxel, voxelRnd, waveAt, type VoxelSignal } from "./motion";
import { layPlaza } from "./plaza";
import { fitGeometry } from "../renderer";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { LAB_LAYOUTS } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";

const DT = 1 / 60;

function playing() {
  const layout = LAB_LAYOUTS["ambient-anchor"];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  const st = mockStage({ geo, size }, { light: false, ambient: true, palette: new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]), ground: [0.1, 0.1, 0.12] });
  const m = createVoxelMotion();
  restartVoxel(m, layPlaza(st, room(st), () => null, () => voxelRnd(m)), 7);
  return m;
}

const quiet = (): VoxelSignal => ({ bands: new Float32Array(24).fill(0.4), beat: 0, beatWeight: 0, bassHit: 0, midHit: 0, highHit: 0, loudness: 0.6, drive: 1 });

describe("stepVoxel", () => {
  it("slams the lowest waiting cube home within one frame of FALL after the beat", () => {
    const m = playing();
    for (let k = 0; k < 30; k++) stepVoxel(m, quiet(), DT, k * DT, true);
    const lowest = m.cubes.reduce((a, c) => (c.z < a.z ? c : a));
    stepVoxel(m, { ...quiet(), beat: 1 }, DT, 0.5, true);
    expect(lowest.fall).toBeGreaterThanOrEqual(0);
    let t = DT;
    while (m.impacts.length === 0 && t < 1) {
      stepVoxel(m, quiet(), DT, 0.5 + t, true);
      t += DT;
    }
    expect(t).toBeGreaterThanOrEqual(FALL);
    expect(t).toBeLessThan(FALL + 2 * DT);
    // The blow dents the block it lands on before the ring climbs out.
    const hit = m.impacts[0];
    expect(waveAt(m.impacts, hit.cell)).toBeLessThan(0);
  });

  it("drops nothing under Calm or paused", () => {
    const m = playing();
    const n = m.cubes.length;
    for (let k = 0; k < 60; k++) stepVoxel(m, { ...quiet(), beat: 1, bassHit: 1, midHit: 1, highHit: 1 }, DT, k * DT, false);
    expect(m.cubes.length).toBe(n);
    expect(m.cubes.every((c) => c.fall < 0)).toBe(true);
    expect(m.impacts).toHaveLength(0);
  });
});
