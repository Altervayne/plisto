// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { COURSE_LAG, domeWords, openingRadius, swell, tremor } from "./layout";
import { createFollower, guards, stepFollower } from "../shared/concrete";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Frame, Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LYRICS: VisRect = [340, 300, 600, 220];

const colours = (ambient: boolean): Pick<Frame, "light" | "ambient" | "palette" | "ground"> => ({
  light: false,
  ambient,
  palette: new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]),
  ground: [0.1, 0.1, 0.12],
});

// A long two-line title: every block of words widened and grown a line taller, kept on the stage.
function longTitle(id: LabLayoutId): VisRect[] {
  const { width } = LAB_LAYOUTS[id];
  return LAB_LAYOUTS[id].hush.map(([x, y, w, h]) => {
    const x0 = Math.max(0, x - 140);
    return [x0, y, Math.min(width, x + w + 140) - x0, h + 40];
  });
}

function guardsOf(id: LabLayoutId, hush: VisRect[]) {
  const layout = { ...LAB_LAYOUTS[id], hush };
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  const G = guards(mockStage({ geo, size }, colours(isAmbientLayout(id))));
  return { G, ax: G.art[0] + G.art[2] / 2, ay: G.art[1] + G.art[3] / 2 };
}

const corners = (q: VisRect): [number, number][] => [
  [q[0], q[1]],
  [q[0] + q[2], q[1]],
  [q[0], q[1] + q[3]],
  [q[0] + q[2], q[1] + q[3]],
];

const cases: [string, LabLayoutId, VisRect[]][] = [];
for (const id of LAB_LAYOUT_IDS) {
  cases.push([`${id}`, id, LAB_LAYOUTS[id].hush]);
  cases.push([`${id}, long title`, id, longTitle(id)]);
  if (isAmbientLayout(id)) cases.push([`${id}, long title and lyric box`, id, [...longTitle(id), LYRICS]]);
}

describe("the opening", () => {
  for (const [name, id, hush] of cases) {
    it(`holds the centred words or washes them, ${name}`, () => {
      const { G, ax, ay } = guardsOf(id, hush);
      const r0 = openingRadius(G, ax, ay);
      expect(r0).toBeLessThanOrEqual(G.art[2] * 0.9 + 1e-6);
      if (!G.center) return;
      const dome = domeWords(G, ax, ay, r0);
      for (const q of G.text) {
        const inside = corners(q).every(([x, y]) => Math.hypot(x - ax, y - ay) <= r0 - 8);
        expect(inside || dome.includes(q)).toBe(true);
      }
    });
  }

  it("opens wide enough for the words that sit against the cover", () => {
    const { G, ax, ay } = guardsOf("player", LAB_LAYOUTS.player.hush);
    const r0 = openingRadius(G, ax, ay);
    for (const q of G.text) {
      for (const [x, y] of corners(q)) {
        const d = Math.hypot(x - ax, y - ay);
        if (d < G.art[2] * 0.9 - 14) expect(d).toBeLessThanOrEqual(r0);
      }
    }
  });
});

describe("the tremor", () => {
  const lit = (age: number, n: number) => Array.from({ length: n }, (_, k) => tremor([{ age, w: 1 }], k));

  it("has not reached a course before its turn", () => {
    const e = lit(COURSE_LAG * 3.5, 8);
    expect(e[0]).toBeGreaterThan(0);
    expect(e[3]).toBeGreaterThan(0);
    expect(e[4]).toBe(0);
    expect(e[7]).toBe(0);
  });

  it("runs outward: each course peaks later than the one inside it", () => {
    const peakAt = (k: number) => {
      let best = 0;
      let at = 0;
      for (let t = 0; t < 2; t += 0.002) {
        const e = tremor([{ age: t, w: 1 }], k);
        if (e > best) {
          best = e;
          at = t;
        }
      }
      return at;
    };
    for (let k = 0; k < 6; k++) expect(peakAt(k + 1)).toBeGreaterThan(peakAt(k));
  });

  it("bears down harder on the wide courses and not at all with no tremor", () => {
    expect(swell(10, 1)).toBeGreaterThan(swell(1, 1));
    expect(swell(10, 0)).toBe(1);
    expect(tremor([], 3)).toBe(0);
  });
});

describe("Calm", () => {
  const frame = (drive: number, beat: number): Frame =>
    ({
      dt: 1 / 30,
      playing: true,
      still: false,
      sig: { drive, beat, beatWeight: beat, bands: new Float32Array(24).fill(0.9), loudness: 0.6, bass: 0.9, mid: 0.9, high: 0.9, surge: 1, cut: 1 },
    }) as unknown as Frame;

  it("fires no beat, sets no jolt and reads no band", () => {
    const S = createFollower();
    for (let i = 0; i < 10; i++) stepFollower(S, frame(0, 1), 3);
    expect(S.fired).toBe(0);
    expect(S.hit).toBe(0);
    expect(Math.abs(S.sx)).toBe(0);
    expect(Math.abs(S.sy)).toBe(0);
    expect(S.surge).toBe(0);
    expect(S.cut).toBe(0);
    const T = createFollower();
    for (let i = 0; i < 10; i++) stepFollower(T, { ...frame(0, 0), sig: { ...frame(0, 0).sig, bands: new Float32Array(24) } }, 3);
    expect(Array.from(S.lev)).toEqual(Array.from(T.lev));
  });

  it("fires a beat at Balanced", () => {
    const S = createFollower();
    stepFollower(S, frame(1, 1), 3);
    expect(S.fired).toBeGreaterThan(0);
  });
});
