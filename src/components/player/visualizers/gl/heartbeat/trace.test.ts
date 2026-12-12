// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { STEP, TRAVEL, layTrace, lineHeights, seedPulses, stepPulses } from "./trace";
import { room } from "../shared/lines";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { Pulse } from "./trace";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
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

// The loudest the line can stand: every band and motion field high.
const loud = (): VisualSignal => ({ ...restSignal(), bands: new Float32Array(24).fill(1), bassMotion: 1.6, midMotion: 1.6, highMotion: 1.6, drive: 1.6, level: 1 });

// A long two-line title beside the cover, and a lyric box across the middle of the stage.
const LONG_TITLE: VisRect[] = [[650, 190, 440, 260]];
const LYRICS: VisRect[] = [[650, 239, 440, 171], [240, 300, 800, 120]];

describe("layTrace", () => {
  const cases: [string, ReturnType<typeof roomOf>][] = [
    ...LAB_LAYOUT_IDS.map((id): [string, ReturnType<typeof roomOf>] => [id, roomOf(id)]),
    ["ambient-side long title", roomOf("ambient-side", LONG_TITLE)],
    ["ambient-side lyrics", roomOf("ambient-side", LYRICS)],
    ["ambient lyrics", roomOf("ambient", [...LAB_LAYOUTS.ambient.hush, [240, 300, 800, 120]])],
  ];

  // Where no clear height exists (the lab's small tile with the title beside it) the line runs flat behind the words,
  // under the veil, and never climbs into them.
  it("never lifts the line into a block of words, or the tile in the corner place, at its tallest", () => {
    for (const [name, L] of cases) {
      const T = layTrace(L);
      const hts = new Float32Array(T.up.length);
      const pulses: Pulse[] = [0.05, 0.2, 0.4].map((age) => ({ age, w: 1.5, own: false }));
      for (const flow of [0, 0.13, 0.31]) {
        lineHeights(T, loud(), pulses, flow, hts);
        const blocks = L.hush.concat(L.center ? [] : [L.tile]);
        for (let i = 0; i < hts.length; i++) {
          const x = i * STEP;
          const y = T.base - hts[i];
          for (const r of blocks) {
            if (x < r[0] || x > r[0] + r[2]) continue;
            const inside = y > r[1] && y < r[1] + r[3];
            if (inside) expect(hts[i], `${name} at x ${x}`).toBe(0);
          }
        }
      }
    }
  });

  it("drops under the title beside a centered cover in ambient, clear of the words", () => {
    for (const hush of [undefined, LONG_TITLE]) {
      const L = roomOf("ambient-side", hush);
      const T = layTrace(L);
      const title = L.hush[0];
      expect(T.base).toBeGreaterThan(title[1] + title[3]);
      const hts = new Float32Array(T.up.length);
      lineHeights(T, loud(), [{ age: 0.3, w: 1.5, own: false }], 0.2, hts);
      for (let i = 0; i < hts.length; i++) {
        const x = i * STEP;
        if (x >= title[0] && x <= title[0] + title[2]) expect(T.base - hts[i]).toBeGreaterThanOrEqual(title[1] + title[3] + 12);
      }
    }
  });

  it("starts the spikes at the cover's edges when centered and at the anchor's centre in the corner place", () => {
    const c = roomOf("player").cover;
    expect([layTrace(roomOf("player")).ox0, layTrace(roomOf("player")).ox1]).toEqual([c.x, c.x + c.w]);
    const a = roomOf("player-corner").cover;
    expect([layTrace(roomOf("player-corner")).ox0, layTrace(roomOf("player-corner")).ox1]).toEqual([a.cx, a.cx]);
  });
});

describe("the beat", () => {
  const quiet = (): VisualSignal => ({ ...restSignal(), bands: new Float32Array(24), drive: 1, level: 0.6 });
  const dt = 1 / 60;

  function run(sig: (frame: number) => VisualSignal, frames: number, playing = true) {
    const pulses: Pulse[] = [];
    let idle = 0;
    for (let i = 0; i < frames; i++) {
      const s = sig(i);
      idle = stepPulses(pulses, s, playing && s.drive > 0, idle, dt);
    }
    return pulses;
  }

  it("sends a spike out of both edges of the cover, grown into the beat weight", () => {
    const L = roomOf("ambient");
    const T = layTrace(L);
    const hts = new Float32Array(T.up.length);
    lineHeights(T, quiet(), [], 0, hts);
    expect(Math.max(...hts.map(Math.abs))).toBe(0);

    const pulses = run((i) => ({ ...quiet(), beat: i === 0 ? 1 : 0, beatWeight: i < 6 ? 1 : 0 }), 6);
    expect(pulses).toHaveLength(1);
    expect(pulses[0].w).toBeCloseTo(1.2);
    lineHeights(T, quiet(), pulses, 0, hts);
    const peak = (from: number, to: number) => {
      let m = 0;
      for (let i = Math.max(0, Math.floor(from / STEP)); i < Math.min(hts.length, to / STEP); i++) m = Math.max(m, hts[i]);
      return m;
    };
    expect(peak(T.ox1, T.ox1 + 120)).toBeGreaterThan(T.H0 * 0.5);
    expect(peak(T.ox0 - 120, T.ox0)).toBeGreaterThan(T.H0 * 0.5);
    expect(peak(T.ox1 + 300, L.W)).toBeLessThan(1);
  });

  it("runs a spike out and lets it go once it has crossed the line", () => {
    const pulses = run((i) => ({ ...quiet(), beat: i === 0 ? 0.8 : 0 }), Math.ceil((TRAVEL * 1.25) / dt) + 2);
    expect(pulses).toEqual([]);
  });

  it("starts nothing from a beat under Calm or paused, where a resting pulse leaves instead", () => {
    const calm = run((i) => ({ ...quiet(), drive: 0, beat: i % 20 === 0 ? 1 : 0 }), 60);
    expect(calm).toEqual([]);
    const paused = run((i) => ({ ...quiet(), beat: i % 20 === 0 ? 1 : 0 }), 60, false);
    expect(paused).toEqual([]);
    const resting = run(() => ({ ...quiet(), drive: 0 }), 170);
    expect(resting).toHaveLength(1);
    expect(resting[0].own).toBe(true);
  });

  it("seeds one resting pulse already on its way, so a first frame shows the spike", () => {
    expect(seedPulses()).toEqual([{ age: 0.26, w: 0.55, own: true }]);
  });
});
