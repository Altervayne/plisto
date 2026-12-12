// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { MAX_RINGS, RING_LIFE, layoutSources, packRings, stepAmps, stepRings } from "./field";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Pt, Ring } from "./field";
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

const beat = (w = 1) => ({ ...restSignal(), beat: w, drive: 1 });
const at: [Pt, Pt] = [[100, 50], [300, 50]];

describe("stepRings", () => {
  it("drops the rings at the two sources in turn", () => {
    const rings: Ring[] = [];
    let turn = 0;
    const seen: Pt[] = [];
    for (let i = 0; i < 5; i++) {
      turn = stepRings(rings, at, turn, beat(), true, 0);
      seen.push(rings[rings.length - 1].at);
    }
    expect(seen.map((p) => p[0])).toEqual([100, 300, 100, 300, 100]);
  });

  it("drops none without a live beat", () => {
    const rings: Ring[] = [];
    expect(stepRings(rings, at, 0, beat(), false, 0.016)).toBe(0);
    expect(stepRings(rings, at, 0, { ...restSignal(), beat: 0, drive: 1 }, true, 0.016)).toBe(0);
    expect(rings).toHaveLength(0);
  });

  it("keeps at most the shader's rings and retires them after their life", () => {
    const rings: Ring[] = [];
    let turn = 0;
    for (let i = 0; i < MAX_RINGS + 4; i++) turn = stepRings(rings, at, turn, beat(), true, 0);
    expect(rings).toHaveLength(MAX_RINGS);
    stepRings(rings, at, turn, restSignal(), false, RING_LIFE + 0.1);
    expect(rings).toHaveLength(0);
  });
});

describe("packRings", () => {
  it("packs a ring as position, radius and a strength that fades to nothing", () => {
    const out = new Float32Array(MAX_RINGS * 4);
    packRings([{ at: [10, 20], age: 0, w: 1 }], out);
    expect([out[0], out[1], out[2], out[3]]).toEqual([10, 20, 0, 1]);
    packRings([{ at: [10, 20], age: RING_LIFE, w: 1 }], out);
    expect(out[3]).toBe(0);
  });
});

describe("stepAmps", () => {
  it("lets bass strengthen the first source and the louder of mids and highs the second", () => {
    const amp: [number, number] = [0.4, 0.4];
    for (let i = 0; i < 60; i++) stepAmps(amp, { ...restSignal(), bass: 1, mid: 0, high: 0 }, 0.1);
    expect(amp[0]).toBeGreaterThan(0.95);
    expect(amp[1]).toBeLessThan(0.35);
  });
});

describe("layoutSources", () => {
  it("puts the sources on the left and right edges of a centred cover, level with its middle", () => {
    const L = roomOf("player");
    const S = layoutSources(L);
    expect(S.at[0][0]).toBeCloseTo(L.cover.cx - L.cover.w / 2 - 3);
    expect(S.at[1][0]).toBeCloseTo(L.cover.cx + L.cover.w / 2 + 3);
    expect(S.at[0][1]).toBe(L.cover.cy);
  });

  it("keeps the sources off the hard rects in every layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const L = roomOf(id);
      const S = layoutSources(L);
      for (const p of S.at) for (const r of L.hard) {
        const inside = p[0] > r[0] && p[0] < r[0] + r[2] && p[1] > r[1] && p[1] < r[1] + r[3];
        if (L.center) expect(inside, id).toBe(false);
      }
      expect(S.sep, id).toBeGreaterThan(0);
    }
  });

  it("moves the sources to the side edges of a block of words over the middle", () => {
    const L = roomOf("ambient", [[240, 300, 800, 120]]);
    const S = layoutSources(L);
    const over = L.hard.find((r) => L.cover.cx > r[0] && L.cover.cx < r[0] + r[2] && L.cover.cy > r[1] && L.cover.cy < r[1] + r[3]);
    if (over) {
      expect(S.at[0][0]).toBeLessThan(over[0]);
      expect(S.at[1][0]).toBeGreaterThan(over[0] + over[2]);
    }
  });
});
