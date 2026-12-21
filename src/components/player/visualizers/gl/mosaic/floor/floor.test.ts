// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { STONE_FLOATS, createMason } from "./mason";
import { chainOf, LINK, frameStrip, ringStrip, twistOf, wheelRings } from "./motifs";
import { pave } from "./pave";
import { planFloor } from "./plan";
import { accents, stoneBox, toned } from "./stones";
import { laidAt } from "../floor";
import { makeGrid } from "../../shared/coverPlay";
import { rng } from "../../shared/paint";

// -- Type Imports --
import type { FloorPlan } from "./plan";
import type { MockGeo, MockRgb } from "../../shared/mockStage";
import type { VisRect } from "../../../../../../visRuntime/protocol";

const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** A 32 px cover painted by a function of its unit square. */
function cover(paint: (u: number, v: number) => MockRgb) {
  const n = 32;
  const px = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) px.set([...paint(i / n, j / n), 255], (j * n + i) * 4);
  }
  return makeGrid(px, n, n, n);
}

function geo(tile: VisRect, hush: VisRect[], floor: number): MockGeo {
  return { cover: tile, radius: 12, text: tile, avoid: [], place: "center", tile, tileRadius: 12, hush, floor, mask: null, controls: [] };
}

const PLAYER = { w: 1000, h: 680, geo: geo([330, 90, 340, 340], [[300, 450, 400, 28], [320, 484, 360, 20]], 600) };
const SIDE = { w: 1280, h: 800, geo: geo([170, 125, 400, 400], [[650, 239, 440, 171]], 657) };
const CORNER = { w: 1280, h: 800, geo: geo([48, 45, 104, 104], [[170, 45, 300, 104]], 657) };

const holds = (a: VisRect, b: VisRect) => a[0] <= b[0] && a[1] <= b[1] && a[0] + a[2] >= b[0] + b[2] && a[1] + a[3] >= b[1] + b[3];

describe("planFloor", () => {
  it("sets every block of words on a plain field", () => {
    for (const st of [PLAYER, SIDE, CORNER]) {
      const p = planFloor(st);
      for (const r of st.geo.hush) expect([p.mat, ...p.panels].some((q) => holds(q, r))).toBe(true);
    }
  });

  it("turns the wheel round a centred cover, and round a rosette clear of a corner one", () => {
    const p = planFloor(PLAYER);
    expect([p.corner, p.cx, p.cy]).toEqual([false, 500, 260]);
    const q = planFloor(CORNER);
    expect(q.corner).toBe(true);
    const dx = Math.max(q.mat[0] - q.cx, 0, q.cx - q.mat[0] - q.mat[2]);
    const dy = Math.max(q.mat[1] - q.cy, 0, q.cy - q.mat[1] - q.mat[3]);
    expect(Math.hypot(dx, dy)).toBeGreaterThan(q.rim);
    expect(q.cy + q.rim).toBeLessThan(q.foot);
  });
});

describe("createMason", () => {
  it("fits a cell round what is laid, and refuses one with no room", () => {
    const m = createMason(100, 100, 0, rng(1));
    const s = { front: [100, 100, 100] as MockRgb, back: [100, 100, 100] as MockRgb };
    m.reserve(0, 0, 50, 100);
    m.lay([10, 10], [20, 10], [20, 20], [10, 20], s);
    expect(m.count).toBe(0);
    m.lay([45, 10], [55, 10], [55, 20], [45, 20], s);
    expect(m.count).toBeGreaterThan(0);
    for (let i = 0; i < m.count; i++) expect(m.data[i * STONE_FLOATS]).toBeGreaterThanOrEqual(49);
  });
});

describe("strips", () => {
  it("close on themselves without a jump", () => {
    for (const st of [ringStrip(100, 100, 40, 10), frameStrip([20, 30, 200, 120], 8, 12)]) {
      const step = st.len / 400;
      for (let i = 0; i < 400; i++) {
        const a = st.at(i * step, 6);
        const b = st.at((i + 1) * step, 6);
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(step * 1.5);
      }
    }
  });

  it("carry whole ornaments: an even number of loops, whole lozenges, rings that grow outward", () => {
    for (const len of [300, 911, 1777]) {
      expect(twistOf(len, 40).loops % 2).toBe(0);
      expect(chainOf(len, 50) % LINK).toBe(0);
    }
    const r = wheelRings(100, 400, 24);
    expect(r[0]).toBe(100);
    expect(r[r.length - 1]).toBeCloseTo(400, 6);
    for (let i = 2; i < r.length; i++) expect(r[i] - r[i - 1]).toBeGreaterThan(r[i - 1] - r[i - 2]);
  });
});

describe("stones", () => {
  it("cuts three marbles from any cover, one with no colour at all included", () => {
    expect(accents(cover((u) => (u < 0.4 ? [210, 40, 40] : u < 0.7 ? [30, 80, 210] : [230, 200, 60])))).toHaveLength(3);
    expect(accents(cover((u) => [u * 200, u * 200, u * 200]))).toHaveLength(3);
  });

  it("turns a stone to another colour of the same tone", () => {
    for (const dark of [true, false]) {
      const box = stoneBox(cover((u) => (u < 0.4 ? [210, 40, 40] : u < 0.7 ? [30, 80, 210] : [230, 200, 60])), dark ? [16, 16, 20] : [243, 243, 247], dark);
      for (const m of box.marbles) {
        for (const s of [m.deep, m.base, m.pale]) expect(Math.abs(luma(s.front) - luma(s.back))).toBeLessThan(26);
      }
    }
  });

  it("moves a colour to the tone asked for", () => {
    expect(luma(toned([40, 120, 90], 80))).toBeCloseTo(80, 0);
  });
});

describe("pave", () => {
  const run = (st: typeof PLAYER) => {
    const p: FloorPlan = planFloor(st);
    const m = createMason(st.w, st.h, p.u * 0.16, rng(311));
    const box = stoneBox(cover((u, v) => [u * 255, v * 255, 120]), [16, 16, 20], true);
    for (const _ of pave(m, p, box, rng(733))) void _;
    return { p, m };
  };

  it("covers the stage and leaves the tile's tray empty", () => {
    for (const st of [PLAYER, CORNER]) {
      const { p, m } = run(st);
      let area = 0;
      for (let i = 0; i < m.count; i++) {
        const q = Array.from(m.data.subarray(i * STONE_FLOATS, i * STONE_FLOATS + 8));
        let a = 0;
        for (let k = 0; k < 4; k++) a += q[k * 2] * q[((k + 1) % 4) * 2 + 1] - q[((k + 1) % 4) * 2] * q[k * 2 + 1];
        area += Math.abs(a) / 2;
        const x = (q[0] + q[2] + q[4] + q[6]) / 4;
        const y = (q[1] + q[3] + q[5] + q[7]) / 4;
        expect(x > p.tile[0] + 2 && x < p.tile[0] + p.tile[2] - 2 && y > p.tile[1] + 2 && y < p.tile[1] + p.tile[3] - 2).toBe(false);
      }
      expect(area / (st.w * st.h - p.tile[2] * p.tile[3])).toBeGreaterThan(0.93);
    }
  });

  it("lays the same floor every time", () => {
    const a = run(PLAYER).m;
    const b = run(PLAYER).m;
    expect(b.count).toBe(a.count);
    expect(b.data.every((v, i) => Object.is(v, a.data[i]))).toBe(true);
  });
});

describe("laidAt", () => {
  it("keeps the first border in a quiet passage and lays the whole floor on a loud one", () => {
    expect(laidAt(0.1)).toBeCloseTo(0.2, 6);
    expect(laidAt(0.88)).toBeGreaterThan(1.035);
    let last = 0;
    for (let l = 0; l <= 1; l += 0.05) {
      expect(laidAt(l)).toBeGreaterThanOrEqual(last);
      last = laidAt(l);
    }
  });
});
