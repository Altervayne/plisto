// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { inks } from "./lines";
import { mockStage } from "./mockStage";
import { beatFollow, followBeat, keepBeats, quietRects, ringInks, sdRound, stageBox } from "./rings";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { MockRgb } from "./mockStage";
import type { BeatMark } from "./rings";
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

const contains = (a: VisRect, b: VisRect) => a[0] <= b[0] && a[1] <= b[1] && a[0] + a[2] >= b[0] + b[2] && a[1] + a[3] >= b[1] + b[3];

describe("ringInks", () => {
  const mean = (c: MockRgb) => (c[0] + c[1] + c[2]) / 3;
  const palette: MockRgb[] = [[230, 128, 90], [59, 149, 173], [12, 12, 26]];

  it("lifts the cover colours on the dark ground and deepens them on the light one, inside 0..255", () => {
    const dark = ringInks(palette, 0);
    const light = ringInks(palette, 1);
    for (const c of dark) expect(mean(c)).toBeGreaterThan(100);
    for (const c of light) expect(mean(c)).toBeLessThan(100);
    for (const c of [...dark, ...light]) for (const v of c) expect(v >= 0 && v <= 255).toBe(true);
  });

  it("is its own formula, not the line scenes' inks", () => {
    expect(ringInks(palette, 0)).not.toEqual(inks(palette, false));
  });
});

describe("followBeat", () => {
  it("rises within a few frames of a beat and falls back after it", () => {
    const s = beatFollow();
    const dt = 1 / 60;
    followBeat(s, { beat: 1, beatWeight: 0 }, dt);
    let env = 0;
    for (let i = 0; i < 4; i++) env = followBeat(s, { beat: 0, beatWeight: 0 }, dt);
    expect(env).toBeGreaterThan(0.5);
    for (let i = 0; i < 90; i++) env = followBeat(s, { beat: 0, beatWeight: 0 }, dt);
    expect(env).toBeLessThan(0.01);
  });

  it("stays at rest with no beat and no weight, as under Calm", () => {
    const s = beatFollow();
    for (let i = 0; i < 60; i++) expect(followBeat(s, { beat: 0, beatWeight: 0 }, 1 / 60)).toBe(0);
  });
});

describe("keepBeats", () => {
  it("keeps the last four beats, oldest first", () => {
    const list: BeatMark[] = [];
    for (let t = 0; t < 6; t++) keepBeats(list, { beat: t % 2 ? 0 : 1 }, t);
    keepBeats(list, { beat: 1 }, 6);
    keepBeats(list, { beat: 1 }, 7);
    expect(list.map((b) => b.t)).toEqual([2, 4, 6, 7]);
    expect(list[0].a).toBe(1);
  });
});

describe("stageBox", () => {
  it("is the hero column in the Player and the whole stage in ambient", () => {
    const player = stageOf("player");
    const mask = player.geo.mask as VisRect;
    expect(stageBox(player)).toMatchObject({ x0: mask[0], x1: mask[0] + mask[2] });
    const ambient = stageOf("ambient-side");
    expect(stageBox(ambient)).toMatchObject({ x0: 0, x1: ambient.w, w: ambient.w });
  });
});

describe("quietRects", () => {
  it("joins the corner tile to the words beside it, so the gap between them rests too", () => {
    const st = stageOf("player-corner");
    const out = quietRects(st.geo);
    expect(out).toHaveLength(st.geo.hush.length);
    const joined = out.find((r) => contains(r, st.geo.tile));
    expect(joined).toBeDefined();
    expect(st.geo.hush.some((h) => contains(joined as VisRect, h))).toBe(true);
  });

  it("keeps the words as they are with the cover centered, and never edits the stage's own rects", () => {
    const st = stageOf("ambient-side");
    const before = JSON.stringify(st.geo.hush);
    expect(quietRects(st.geo)).toEqual(st.geo.hush);
    quietRects({ ...stageOf("player-corner").geo, hush: st.geo.hush });
    expect(JSON.stringify(st.geo.hush)).toBe(before);
  });
});

describe("sdRound", () => {
  it("is negative inside, zero on the edge and the distance outside", () => {
    const r: VisRect = [0, 0, 100, 50];
    expect(sdRound(50, 25, r, 10)).toBeLessThan(0);
    expect(sdRound(100, 25, r, 10)).toBeCloseTo(0);
    expect(sdRound(130, 25, r, 10)).toBeCloseTo(30);
  });
});
