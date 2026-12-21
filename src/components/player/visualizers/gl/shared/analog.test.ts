// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { analogBands, analogFrame, blocked, brushedPlate, heat, inside, seeded, spots, trackProgress } from "./analog";
import { mockStage } from "./mockStage";
import { beatFollow, followBeat } from "./rings";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

const colours: Pick<Frame, "light" | "ambient" | "palette" | "ground"> = {
  light: false,
  ambient: false,
  palette: new Float32Array(9),
  ground: [0.05, 0.05, 0.06],
};

function stageOf(id: LabLayoutId) {
  const layout = LAB_LAYOUTS[id];
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, { ...colours, ambient: isAmbientLayout(id) });
}

const IDS = Object.keys(LAB_LAYOUTS) as LabLayoutId[];
const meets = (a: VisRect, b: VisRect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

describe("analogBands", () => {
  const live = new Float32Array(24).fill(0.7);

  it("is the live bands at Balanced and Lively", () => {
    expect(analogBands({ drive: 1, bands: live, loudness: 0.5 })).toBe(live);
    expect(analogBands({ drive: 1.6, bands: live, loudness: 0.5 })).toBe(live);
  });

  it("is a fixed arch scaled by loudness under Calm, whatever the bands do", () => {
    const quiet = analogBands({ drive: 0, bands: live, loudness: 0 });
    const loud = analogBands({ drive: 0, bands: new Float32Array(24), loudness: 1 });
    const arch = (i: number) => 0.55 - 0.3 * (i / 23) + 0.12 * Math.sin(i * 0.9);
    expect(quiet).toHaveLength(24);
    for (let i = 0; i < 24; i++) {
      expect(quiet[i]).toBe(arch(i) * 0.4);
      expect(loud[i]).toBe(arch(i));
    }
  });

  it("gives identical frames for identical Calm input", () => {
    const sig = { drive: 0, bands: live, loudness: 0.6 };
    expect(Array.from(analogBands(sig))).toEqual(Array.from(analogBands({ ...sig, bands: new Float32Array(24) })));
  });
});

describe("beat under Calm", () => {
  it("reads 0 when both beat fields are 0", () => {
    const s = beatFollow();
    for (let i = 0; i < 60; i++) expect(followBeat(s, { beat: 0, beatWeight: 0 }, 1 / 60)).toBe(0);
  });
});

describe("trackProgress", () => {
  it("is the position, 0 when unknown, kept in 0..1", () => {
    expect(trackProgress({ progress: 0.4 })).toBe(0.4);
    expect(trackProgress({ progress: null })).toBe(0);
    expect(trackProgress({})).toBe(0);
    expect(trackProgress({ progress: 1.3 })).toBe(1);
  });
});

describe("heat", () => {
  it("runs from dull red to warm white and clamps its input", () => {
    expect(heat(-1)).toEqual(heat(0));
    expect(heat(2)).toEqual([255, 220, 170]);
    expect(heat(0.5)).toEqual([255, 120, 40]);
  });

  it("never returns a saturated red: a bright red always carries green", () => {
    for (let i = 0; i <= 100; i++) {
      const [r, g, b] = heat(i / 100);
      for (const v of [r, g, b]) expect(v >= 0 && v <= 255).toBe(true);
      if (r >= 200) expect(g).toBeGreaterThanOrEqual(80);
    }
    const full = heat(1);
    expect(full[1]).toBeGreaterThan(200);
  });
});

describe("blocked", () => {
  it("pads the words, the controls and the queue, and the cover only when it is centered", () => {
    const st = stageOf("player");
    const out = blocked(st, 14);
    const padded = (r: VisRect): VisRect => [r[0] - 14, r[1] - 14, r[2] + 28, r[3] + 28];
    expect(out).toContainEqual(padded(st.geo.cover));
    for (const r of st.geo.hush) expect(out).toContainEqual(padded(r));
    for (const q of st.geo.controls) expect(out).toContainEqual(padded(q.rect));
    for (const r of st.geo.avoid) expect(out).toContainEqual(padded(r));
  });

  it("keeps off the corner tile instead of the cover anchor", () => {
    const st = stageOf("player-corner");
    const out = blocked(st, 0);
    expect(out.some((r) => r[0] <= st.geo.tile[0] && r[1] <= st.geo.tile[1] && r[0] + r[2] >= st.geo.tile[0] + st.geo.tile[2])).toBe(true);
    expect(out).not.toContainEqual(st.geo.cover);
  });
});

describe("spots", () => {
  it.each(IDS)("finds free rects off every working part on %s", (id) => {
    const st = stageOf(id);
    const F = analogFrame(st);
    const wall = blocked(st, 14);
    const out = spots(st, 3);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(3);
    for (const r of out) {
      expect(r[2]).toBeGreaterThan(0);
      expect(r[3]).toBeGreaterThan(0);
      expect(r[0]).toBeGreaterThanOrEqual(F.x0);
      expect(r[0] + r[2]).toBeLessThanOrEqual(F.x1 + 12);
      expect(r[1] + r[3]).toBeLessThanOrEqual(F.floor);
      for (const w of wall) expect(meets(r, w)).toBe(false);
    }
  });

  it("returns the biggest first and never overlaps one with another", () => {
    const out = spots(stageOf("ambient"), 3);
    for (let i = 1; i < out.length; i++) {
      expect(out[i][2] * out[i][3]).toBeLessThanOrEqual(out[i - 1][2] * out[i - 1][3]);
      for (let j = 0; j < i; j++) expect(meets(out[i], out[j])).toBe(false);
    }
  });

  it("keeps off the extra rects and honours the minimum aspect", () => {
    const st = stageOf("ambient");
    const base = spots(st, 1)[0];
    const extra: VisRect = [base[0], base[1], base[2], base[3]];
    const out = spots(st, 3, { extra: [extra], minAspect: 0.5 });
    for (const r of out) {
      expect(meets(r, extra)).toBe(false);
      expect(Math.min(r[2], r[3]) / Math.max(r[2], r[3])).toBeGreaterThanOrEqual(0.5);
    }
  });
});

describe("inside", () => {
  it("is true strictly inside a rect and false on its edge or outside", () => {
    const rs: VisRect[] = [[10, 10, 20, 20]];
    expect(inside(20, 20, rs)).toBe(true);
    expect(inside(10, 20, rs)).toBe(false);
    expect(inside(40, 20, rs)).toBe(false);
    expect(inside(20, 20, [])).toBe(false);
  });
});

describe("seeded", () => {
  it("repeats for a seed, differs across seeds and stays in 0..1", () => {
    const a = seeded(7);
    const b = seeded(7);
    for (let i = 0; i < 50; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v >= 0 && v < 1).toBe(true);
    }
    expect(seeded(8)()).not.toBe(seeded(7)());
  });
});

describe("brushedPlate", () => {
  // A scratch that records what it made; a canvas context that accepts any call.
  const made: unknown[] = [];
  const ctx = new Proxy({}, { get: (_t, k) => (k === "getContext" ? undefined : () => undefined), set: () => true });
  const scratch = (w: number, h: number) => {
    const cv = { width: w, height: h, getContext: () => ctx };
    made.push(cv);
    return cv as unknown as OffscreenCanvas;
  };

  it("caches a plate by size, colour and seed, and keeps the cache bounded", () => {
    const first = brushedPlate(scratch, 100, 40, [58, 58, 64], 1);
    expect(brushedPlate(scratch, 100, 40, [58, 58, 64], 1)).toBe(first);
    expect(brushedPlate(scratch, 100, 40, [58, 58, 64], 2)).not.toBe(first);
    for (let i = 0; i < 60; i++) brushedPlate(scratch, 50 + i, 20, [10, 10, 10]);
    const before = made.length;
    expect(brushedPlate(scratch, 100, 40, [58, 58, 64], 1)).not.toBe(first);
    expect(made.length).toBe(before + 1);
  });
});
