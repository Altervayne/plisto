// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createHand, leanOf } from "./hand";
import { outlineOf } from "./shapes";
import { createWall, WALL_CROWD } from "./wall";
import { gap, keep } from "../shared/paint";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { Geometry } from "../kit";
import type { Scratch } from "../shared/paint";
import type { CutKind } from "./shapes";

// A 2D context that counts the fades laid on the pinned paper and draws nothing.
function stubScratch(): { scratch: Scratch; fades: () => number } {
  let fades = 0;
  const make = (w: number, h: number) => {
    const ctx: Record<string | symbol, unknown> = {
      fillRect: () => {
        if (ctx.globalCompositeOperation === "source-atop") fades++;
      },
      restore: () => {
        ctx.globalCompositeOperation = "source-over";
      },
      getImageData: (_x: number, _y: number, iw: number, ih: number) => ({ data: new Uint8ClampedArray(iw * ih * 4).fill(128) }),
    };
    const proxy = new Proxy(ctx, {
      get: (t, p) => (p in t ? t[p] : () => {}),
      set: (t, p, v) => {
        t[p] = v;
        return true;
      },
    });
    return { width: w, height: h, getContext: () => proxy } as unknown as OffscreenCanvas;
  };
  return { scratch: make, fades: () => fades };
}

function stageOf(id: LabLayoutId, light = false) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  const palette = new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]);
  return mockStage({ geo, size }, { light, ambient: isAmbientLayout(id), palette, ground: [0.1, 0.1, 0.12] });
}

const sig = (over: Partial<VisualSignal>) =>
  ({ bass: 0.2, mid: 0.2, high: 0.2, swell: 0.3, loudness: 0.5, beat: 0, beatWeight: 0, drive: 1, ...over }) as VisualSignal;

describe("the lean of the cut", () => {
  it("reads the bands when the sound is live and the clock under Calm", () => {
    expect(leanOf(sig({ bass: 0.9, mid: 0.05, high: 0.05 }), 3)).toBeLessThan(0.2);
    expect(leanOf(sig({ bass: 0.05, mid: 0.1, high: 0.9 }), 3)).toBeGreaterThan(0.7);
    const calm = [0.9, 0.05, 0.05].map((bass, i) => leanOf(sig({ drive: 0, bass, mid: 0.1 * i, high: 1 - bass }), 3));
    expect(new Set(calm).size).toBe(1);
  });

  it("walks over time under Calm, inside 0..1", () => {
    const seen = new Set<number>();
    for (let t = 0; t < 120; t += 0.5) {
      const v = leanOf(sig({ drive: 0 }), t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      seen.add(Math.round(v * 20));
    }
    expect(seen.size).toBeGreaterThan(4);
  });
});

describe("the Calm frames", () => {
  // Bands, groups, kick and flux differ between the two songs; loudness and swell are the same.
  const run = (bandsOf: (i: number) => Partial<VisualSignal>) => {
    const { scratch } = stubScratch();
    const wall = createWall(scratch);
    const hand = createHand();
    const st = stageOf("ambient-corner");
    const rects = keep(st);
    wall.restart(st, { trackSeq: 1 }, rects);
    const trail: number[][] = [];
    for (let i = 0; i < 900; i++) {
      hand.step(wall, rects, sig({ drive: 0, ...bandsOf(i) }), 1 / 60);
      trail.push(...hand.air.map((a) => [a.x, a.y, a.size, a.rot]));
    }
    return { trail, landed: wall.last.map((s) => [s.x, s.y, s.kind]), count: wall.landed };
  };

  it("are identical whatever the bands do", () => {
    const a = run(() => ({}));
    const b = run((i) => ({ bass: (i % 7) / 7, mid: (i % 11) / 11, high: (i % 5) / 5, kick: 1, flux: 1 }) as Partial<VisualSignal>);
    expect(a.count).toBeGreaterThan(11);
    expect(b).toEqual(a);
  });
});

describe("the cutting hand", () => {
  it("cuts one sheet per beat, sized by its weight, and none while three are in the air", () => {
    const { scratch } = stubScratch();
    const wall = createWall(scratch);
    const hand = createHand();
    const st = stageOf("player");
    const rects = keep(st);
    wall.restart(st, { trackSeq: 0 }, rects);
    hand.step(wall, rects, sig({ beat: 1, beatWeight: 1 }), 1 / 60);
    hand.step(wall, rects, sig({ beat: 1, beatWeight: 0 }), 1 / 60);
    hand.step(wall, rects, sig({ beat: 1, beatWeight: 0.5 }), 1 / 60);
    hand.step(wall, rects, sig({ beat: 1, beatWeight: 0.5 }), 1 / 60);
    expect(hand.air).toHaveLength(3);
    for (let i = 0; i < 20; i++) hand.step(wall, rects, sig({}), 1 / 60);
    expect(hand.air).toHaveLength(0);
  });

  it("pins a sheet within 0.2 s of the beat", () => {
    const { scratch } = stubScratch();
    const wall = createWall(scratch);
    const hand = createHand();
    const st = stageOf("player");
    const rects = keep(st);
    wall.restart(st, { trackSeq: 0 }, rects);
    const before = wall.landed;
    hand.step(wall, rects, sig({ beat: 1, beatWeight: 1 }), 1 / 60);
    for (let i = 0; i < 12; i++) hand.step(wall, rects, sig({}), 1 / 60);
    expect(hand.air).toHaveLength(0);
    expect(wall.landed).toBe(before + 1);
  });
});

describe("the wall", () => {
  it("never puts a sheet's centre near the words or the controls", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const { scratch } = stubScratch();
      const wall = createWall(scratch);
      const st = stageOf(id);
      const rects = keep(st);
      wall.restart(st, { trackSeq: 0 }, rects);
      for (let i = 0; i < 80; i++) {
        const s = wall.cut(rects, 0.5, (i % 10) / 10, 0.5);
        if (!s) continue;
        expect(gap(rects, s.x, s.y, ["text", "control"])).toBeGreaterThanOrEqual(s.size * 0.55 * 1.2);
        wall.land(s);
      }
    }
  });

  it("repeats a picture for the same track and starts another for the next", () => {
    const run = (trackSeq: number) => {
      const { scratch } = stubScratch();
      const wall = createWall(scratch);
      const st = stageOf("ambient-side");
      wall.restart(st, { trackSeq }, keep(st));
      return wall.last.map((s) => [s.x, s.y, s.kind, s.size]);
    };
    expect(run(4)).toEqual(run(4));
    expect(run(5)).not.toEqual(run(4));
  });

  it("fades the paper underneath only after the crowd, one step in six", () => {
    const { scratch, fades } = stubScratch();
    const wall = createWall(scratch);
    const st = stageOf("ambient");
    const rects = keep(st);
    wall.restart(st, { trackSeq: 0 }, rects);
    while (wall.landed < WALL_CROWD) wall.land(wall.cut(rects, 0.5, 0.5, 0.5) ?? { ...wall.last[0] });
    expect(fades()).toBe(0);
    for (let i = 0; i < 60; i++) wall.land(wall.cut(rects, 0.5, 0.5, 0.5) ?? { ...wall.last[0] });
    expect(fades()).toBe(10);
  });

  it("keeps only the newest sheets in the lifted set", () => {
    const { scratch } = stubScratch();
    const wall = createWall(scratch);
    const st = stageOf("player");
    const rects = keep(st);
    wall.restart(st, { trackSeq: 0 }, rects);
    for (let i = 0; i < 30; i++) wall.land(wall.cut(rects, 0.5, 0.5, 0.5) ?? { ...wall.last[0] });
    expect(wall.last.length).toBeLessThanOrEqual(6);
  });
});

describe("the cut shapes", () => {
  const kinds: CutKind[] = ["frond", "star", "sliver", "slab", "leaf", "pebble"];

  it("cut the same outline for the same seed, within a unit and a half", () => {
    for (const k of kinds) {
      const a = outlineOf(k, 77);
      expect(outlineOf(k, 77)).toEqual(a);
      expect(a.length).toBeGreaterThan(8);
      for (const [x, y] of a) expect(Math.hypot(x, y)).toBeLessThan(1.6);
    }
  });
});
