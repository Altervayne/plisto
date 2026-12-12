// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { box, createPictureRule, gap, keep, paintKey, rng, seedOf, SETTLE } from "./paint";
import { mockStage } from "./mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LYRICS: VisRect = [340, 300, 600, 220];

const colours = (ambient: boolean, light: boolean): Pick<Frame, "light" | "ambient" | "palette" | "ground"> => ({
  light,
  ambient,
  palette: new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]),
  ground: [0.1, 0.1, 0.12],
});

function stageOf(id: LabLayoutId, opts: { light?: boolean; hush?: VisRect[]; hidden?: boolean } = {}) {
  const base = LAB_LAYOUTS[id];
  const layout = {
    ...base,
    hush: opts.hush ?? base.hush,
    controls: base.controls.map((c) => ({ ...c, shown: !opts.hidden })),
  };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  return mockStage({ geo, size }, colours(isAmbientLayout(id), opts.light ?? false));
}

const cover = {} as ImageBitmap;
const frame = (trackSeq = 0, c: ImageBitmap | null = cover) => ({ trackSeq, cover: c });
const keyOf = (id: LabLayoutId, opts: Parameters<typeof stageOf>[1] = {}, f = frame()) => {
  const st = stageOf(id, opts);
  return paintKey(st, f, keep(st));
};

describe("keep", () => {
  it("keeps paint off the tile, every block of words and every control on each lab layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      const st = stageOf(id);
      const rects = keep(st);
      expect(rects.filter((r) => r.kind === "tile")).toHaveLength(1);
      expect(rects.filter((r) => r.kind === "text")).toHaveLength(st.geo.hush.length);
      expect(rects.filter((r) => r.kind === "control")).toHaveLength(st.geo.controls.length);
      for (const [x, y, w, h] of st.geo.hush) {
        expect(gap(rects, x + w / 2, y + h / 2, ["text"])).toBeLessThan(0);
      }
    }
  });

  it("measures a signed distance, negative inside", () => {
    const rects = [{ x: 10, y: 10, w: 20, h: 20, kind: "text" as const }];
    expect(gap(rects, 20, 20)).toBe(-10);
    expect(gap(rects, 40, 20)).toBe(10);
    expect(gap(rects, 33, 34)).toBe(5);
    expect(gap(rects, 40, 20, ["control"])).toBe(1e9);
  });
});

describe("paintKey", () => {
  it("is the same for the same stage, track and cover", () => {
    for (const id of LAB_LAYOUT_IDS) expect(keyOf(id)).toBe(keyOf(id));
  });

  it("changes with the layout, the theme, the words, the track and the cover", () => {
    const k = keyOf("ambient");
    expect(keyOf("ambient-corner")).not.toBe(k);
    expect(keyOf("ambient", { light: true })).not.toBe(k);
    expect(keyOf("ambient", { hush: [...LAB_LAYOUTS.ambient.hush, LYRICS] })).not.toBe(k);
    expect(keyOf("ambient", {}, frame(1))).not.toBe(k);
    expect(keyOf("ambient", {}, frame(0, {} as ImageBitmap))).not.toBe(k);
  });

  it("keeps the picture through a control fade", () => {
    for (const id of LAB_LAYOUT_IDS) expect(keyOf(id, { hidden: true })).toBe(keyOf(id));
  });

  it("holds no song position, so a seek keeps the picture", () => {
    const st = stageOf("player");
    const rects = keep(st);
    const a = paintKey(st, { ...frame(), progress: 0.1 } as Pick<Frame, "trackSeq" | "cover">, rects);
    const b = paintKey(st, { ...frame(), progress: 0.8 } as Pick<Frame, "trackSeq" | "cover">, rects);
    expect(a).toBe(b);
  });
});

describe("createPictureRule", () => {
  it("builds the first frame at once and keeps an unchanged key", () => {
    const rule = createPictureRule();
    expect(rule.step("a", false)).toBe("first");
    for (let i = 0; i < 10; i++) expect(rule.step("a", false)).toBe("keep");
  });

  it("holds a changed key for the settle frames, then rebuilds once", () => {
    const rule = createPictureRule();
    rule.step("a", false);
    const steps = Array.from({ length: SETTLE + 2 }, () => rule.step("b", false));
    expect(steps[0]).toBe("capture");
    expect(steps.slice(1, SETTLE - 1).every((s) => s === "hold")).toBe(true);
    expect(steps[SETTLE - 1]).toBe("rebuild");
    expect(steps.slice(SETTLE)).toEqual(["keep", "keep"]);
  });

  it("starts one picture for a run of moving layout frames", () => {
    const rule = createPictureRule();
    rule.step("w0", false);
    const drag = Array.from({ length: 20 }, (_, i) => rule.step(`w${i + 1}`, false));
    expect(drag[0]).toBe("capture");
    expect(drag.slice(1).every((s) => s === "hold")).toBe(true);
    const after = Array.from({ length: SETTLE }, () => rule.step("w20", false));
    expect(after.filter((s) => s === "rebuild")).toHaveLength(1);
    expect(after.filter((s) => s === "capture")).toHaveLength(0);
  });

  it("drops the hold when the key comes back before it settles", () => {
    const rule = createPictureRule();
    rule.step("a", false);
    expect(rule.step("b", false)).toBe("capture");
    expect(rule.step("a", false)).toBe("keep");
    expect(rule.step("a", false)).toBe("keep");
  });

  it("builds a still afresh, with nothing to dissolve", () => {
    const rule = createPictureRule();
    rule.step("a", false);
    expect(rule.step("b", true)).toBe("first");
    expect(rule.step("b", false)).toBe("keep");
  });
});

describe("the paint box and the seed", () => {
  it("gives eight colours from a grey cover", () => {
    const tubes = box([
      [128, 128, 128],
      [120, 120, 120],
      [140, 140, 140],
    ]);
    expect(tubes).toHaveLength(8);
    for (const c of tubes) for (const v of c) expect(Number.isFinite(v)).toBe(true);
    expect(new Set(tubes.map((c) => c.map(Math.round).join())).size).toBeGreaterThan(3);
  });

  it("moves the seed with the track and repeats its stream", () => {
    expect(seedOf(0, 11)).not.toBe(seedOf(1, 11));
    const a = rng(seedOf(3, 11));
    const b = rng(seedOf(3, 11));
    for (let i = 0; i < 50; i++) expect(a()).toBe(b());
  });
});
