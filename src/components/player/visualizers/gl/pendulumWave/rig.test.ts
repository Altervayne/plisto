// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { beatPush, layRig, stepRig, swingTarget } from "./rig";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function roomOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  const st = mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
  return room(st);
}

// A long two-line title beside the cover, and a lyric box across the middle of the stage.
const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];
const LYRICS: VisRect[] = [[650, 239, 440, 171], [240, 300, 800, 120]];

const cases: [string, ReturnType<typeof roomOf>][] = [
  ...LAB_LAYOUT_IDS.map((id): [string, ReturnType<typeof roomOf>] => [id, roomOf(id)]),
  ["ambient-side long title", roomOf("ambient-side", LONG_TITLE)],
  ["ambient-side lyrics", roomOf("ambient-side", LYRICS)],
  ["ambient lyrics", roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, [240, 300, 800, 120]])],
];

const dt = 1 / 60;

describe("the rows", () => {
  it("hang one each side of the cover in the Player and start at its edges", () => {
    for (const id of ["player", "ambient"] as const) {
      const L = roomOf(id);
      const [left, right] = layRig(L).rows;
      expect(left.length).toBeGreaterThan(0);
      expect(right.length).toBeGreaterThan(0);
      expect(Math.max(...left.map((p) => p.px))).toBeLessThan(L.cover.x);
      expect(Math.min(...right.map((p) => p.px))).toBeGreaterThan(L.cover.x + L.cover.w);
    }
  });

  it("cuts each length so pendulum k swings k more times than the longest per cycle", () => {
    const row = layRig(roomOf("ambient")).rows[0];
    for (const p of row) expect(p.w * Math.sqrt(p.len)).toBeCloseTo(row[0].w * Math.sqrt(row[0].len), 6);
  });
});

describe("the swing cap", () => {
  // The loudest swing with a beat three times a second, every pendulum pushed at once.
  function bobs(L: ReturnType<typeof roomOf>) {
    const rig = layRig(L);
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      stepRig(rig, dt, 0.5, i % 20 === 0 ? 1 : 0);
      for (const row of rig.rows) for (const p of row) out.push({ x: p.x, y: p.y });
    }
    return { rig, out };
  }

  it("keeps every bob off every block of words and every control, and on the stage, in every layout", () => {
    for (const [name, L] of cases) {
      const { out } = bobs(L);
      const blocks = L.hush.concat(L.ctl, L.center ? [] : [L.tile]);
      const bad = out.filter((b) => b.x <= 0 || b.x >= L.W || blocks.some((r) => b.x > r[0] && b.x < r[0] + r[2] && b.y > r[1] && b.y < r[1] + r[3]));
      expect(bad.slice(0, 1), name).toEqual([]);
    }
  });

  it("never lets a pendulum past its own cap", () => {
    for (const [name, L] of cases) {
      const { rig } = bobs(L);
      expect(rig.rows.flat().filter((p) => Math.abs(p.th) > p.cap + 1e-9).length, name).toBe(0);
    }
  });
});

describe("the motion", () => {
  it("holds a swing near its target, loud or quiet", () => {
    const rig = layRig(roomOf("ambient"));
    const p = rig.rows[0][0];
    for (const target of [0.1, 0.18]) {
      let peak = 0;
      for (let i = 0; i < 60 * 30; i++) {
        stepRig(rig, dt, target, 0);
        if (i > 60 * 20) peak = Math.max(peak, Math.abs(p.th));
      }
      expect(peak).toBeGreaterThan(Math.min(target, p.cap) * 0.7);
      expect(peak).toBeLessThan(Math.min(target, p.cap) * 1.3);
    }
  });

  it("pushes outward on a beat only while playing with the drive up", () => {
    expect(beatPush(0, true)).toBe(0);
    expect(beatPush(1, false)).toBe(0);
    expect(beatPush(1, true)).toBeGreaterThan(beatPush(0.2, true));
    expect(swingTarget(1, true)).toBeGreaterThan(swingTarget(0, true));
    expect(swingTarget(1, false)).toBe(swingTarget(0, false));
  });
});
