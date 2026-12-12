// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { freeSpot, generation, ground, launch, layField } from "./field";
import { advance } from "./step";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Life } from "./field";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { VisRect } from "../../../../../visRuntime/protocol";

const blank = (): Geometry => ({ cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] });

function stageOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], ...(hush ? { hush } : {}) };
  const geo = blank();
  fitGeometry(geo, layout, layout.height, 1);
  return mockStage({ geo, size: { w: layout.width, h: layout.height, dpr: 1 } }, {
    light: false,
    ambient: isAmbientLayout(id),
    palette: new Float32Array(9),
    ground: [0, 0, 0],
  });
}

const fieldOf = (id: LabLayoutId, hush?: VisRect[]) => layField(room(stageOf(id, hush)), isAmbientLayout(id));

const signal = (loudness: number, beat = 0): VisualSignal => ({ ...restSignal(), bands: new Float32Array(24).fill(0.5), loudness, level: loudness, drive: 1, beat });

const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];

/** Cells alive on dead ground. */
const trapped = (S: Life) => S.alive.reduce((n, a, i) => n + (a && S.dead[i] ? 1 : 0), 0);

describe("life field", () => {
  it("lays the same field twice, already lived in", () => {
    const a = fieldOf("player");
    const b = fieldOf("player");
    expect(a.alive).toEqual(b.alive);
    expect(a.living).toBeGreaterThan(0);
    expect(a.living).toBeLessThan(a.free);
  });

  it("keeps the words, the cover and the rim dead ground", () => {
    for (const id of ["player", "player-corner", "ambient-side", "ambient-anchor"] as const) {
      const S = fieldOf(id, id === "player" ? LONG_TITLE : undefined);
      expect(trapped(S), id).toBe(0);
      expect(S.free, id).toBeGreaterThan(100);
    }
  });

  it("kills the cells under new words and carries on elsewhere", () => {
    const S = fieldOf("ambient-side");
    const count = () => S.alive.reduce((n, a) => n + a, 0);
    const before = count();
    ground(S, room(stageOf("ambient-side", [[400, 300, 600, 200]])));
    expect(trapped(S)).toBe(0);
    expect(count()).toBeLessThan(before);
    expect(count()).toBeGreaterThan(0);
  });

  it("is the same field from the same signal", () => {
    const run = () => {
      const S = fieldOf("ambient-side");
      for (let i = 0; i < 240; i++) advance(S, signal(0.4, i % 30 === 0 ? 1 : 0), 1 / 60, true);
      return S.alive;
    };
    expect(run()).toEqual(run());
  });

  it("launches a pair of gliders on a beat, the other pair on the next", () => {
    const S = fieldOf("player");
    const pairs: number[] = [];
    for (let i = 0; i < 2; i++) {
      pairs.push(S.pair);
      launch(S);
    }
    expect(pairs).toEqual([0, 1]);
    expect(S.pair).toBe(0);
  });

  it("starves the moving shapes in a quiet passage and keeps the field alive in a loud one", () => {
    const run = (loudness: number) => {
      const S = fieldOf("ambient-side");
      let low = S.living;
      for (let i = 0; i < 1200; i++) {
        advance(S, signal(loudness, i % 30 === 0 ? 1 : 0), 1 / 60, true);
        low = Math.min(low, S.living);
      }
      return { S, low };
    };
    const quiet = run(0);
    const loud = run(1);
    expect(trapped(quiet.S)).toBe(0);
    expect(trapped(loud.S)).toBe(0);
    expect(loud.S.living).toBeGreaterThan(quiet.S.living);
  });

  it("finds free spots clear of dead ground", () => {
    const S = fieldOf("player", LONG_TITLE);
    for (let i = 0; i < 50; i++) {
      const at = freeSpot(S, null);
      if (at) expect(S.dead[at[1] * S.cols + at[0]]).toBe(0);
    }
  });

  it("steps a generation without a draw when births always take", () => {
    const S = fieldOf("player");
    const seed = S.seed;
    generation(S, 1);
    expect(S.seed).toBe(seed);
  });
});
