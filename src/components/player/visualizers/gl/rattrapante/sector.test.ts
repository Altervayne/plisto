// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { dialRoom, edgeOf, hubRect, layoutDial, sectorDistance } from "./sector";
import { TAU, dir, distToRect } from "./shapes";
import { fitGeometry } from "../renderer";
import { stageRects } from "../stageRects";
import { LAB_LAYOUTS, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { DialLayout } from "./sector";
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LAYOUTS: LabLayoutId[] = ["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"];
const AMBIENT: LabLayoutId[] = ["ambient", "ambient-side", "ambient-corner", "ambient-anchor"];

function roomOf(id: LabLayoutId, hush?: VisRect[]) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = {
    cover: [0, 0, 1, 1],
    radius: 16,
    coverShown: true,
    place: "center",
    tile: null,
    mask: null,
    floor: null,
    hush: [],
    controls: [],
  };
  fitGeometry(geo, hush ? { ...layout, hush } : layout, size.h, 1);
  const rects = stageRects(geo, size);
  const m = geo.mask;
  const mask: VisRect | null = m ? [m[0], rects.height - m[1] - m[3], m[2], m[3]] : null;
  const floor = geo.floor == null ? null : rects.height - geo.floor;
  return { rects, room: dialRoom(rects, mask, floor, AMBIENT.includes(id)) };
}

/** The bounds of the swept face, sampled, and its least distance to the parts: negative inside one. */
function sweep(L: DialLayout, parts: VisRect[]) {
  const out = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, clear: Infinity };
  for (let i = 0; i <= 120; i++) {
    const [dx, dy] = dir(L.a0 + ((L.a1 - L.a0) * i) / 120);
    for (let t = 0; t <= L.R; t += 4) {
      const x = L.cx + dx * t;
      const y = L.cy + dy * t;
      out.minX = Math.min(out.minX, x);
      out.maxX = Math.max(out.maxX, x);
      out.minY = Math.min(out.minY, y);
      out.maxY = Math.max(out.maxY, y);
      for (const r of parts) {
        const inside = x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3];
        out.clear = Math.min(out.clear, inside ? -Math.min(x - r[0], r[0] + r[2] - x, y - r[1], r[1] + r[3] - y) : distToRect(x, y, r));
      }
    }
  }
  return out;
}

// Rays are cast at 720 angles, so a corner may reach between two of them by a fraction of a pixel per radius unit.
const SLACK = 2;

describe("dialRoom", () => {
  it("never makes the cover a working part", () => {
    for (const id of LAYOUTS) {
      const { rects, room } = roomOf(id);
      const [x, y, w, h] = rects.cover;
      for (const r of room.parts) expect(distToRect(x + w / 2, y + h / 2, r)).toBeGreaterThan(0);
    }
  });

  it("keeps every word, control, the stage outside the mask and the corner tile", () => {
    const { rects, room } = roomOf("player-corner");
    const inside = (r: VisRect) => room.parts.some((p) => p[0] <= r[0] && p[1] <= r[1] && p[0] + p[2] >= r[0] + r[2] && p[1] + p[3] >= r[1] + r[3]);
    for (const r of rects.hush) expect(inside(r)).toBe(true);
    for (const c of rects.controls) expect(inside(c.rect)).toBe(true);
    expect(rects.tile && inside(rects.tile)).toBe(true);
    // The queue, right of the hero column.
    expect(inside([845, 100, 150, 400])).toBe(true);
    expect(room.floor).toBeLessThan(rects.height - 80);
  });
});

describe("layoutDial", () => {
  for (const id of LAYOUTS) {
    describe(id, () => {
      const { room } = roomOf(id);
      const L = layoutDial(room);

      it("sweeps a sector no working part, the floor or the stage edge reaches", () => {
        expect(L.a1 - L.a0).toBeGreaterThanOrEqual(1.0);
        expect(L.a1 - L.a0).toBeLessThanOrEqual(2.3 + 1e-9);
        const edge = edgeOf(room.W, room.H);
        const s = sweep(L, room.parts);
        expect(s.minX).toBeGreaterThanOrEqual(edge - SLACK);
        expect(s.maxX).toBeLessThanOrEqual(room.W - edge + SLACK);
        expect(s.minY).toBeGreaterThanOrEqual(edge - SLACK);
        expect(s.maxY).toBeLessThanOrEqual(room.floor + SLACK);
        expect(s.clear).toBeGreaterThan(-SLACK);
      });

      it("places every counter clear of the working parts, the hub, the sector and each other", () => {
        expect(L.subs.length).toBeGreaterThanOrEqual(1);
        const edge = edgeOf(room.W, room.H);
        for (const q of L.subs) {
          expect(q.x - q.r).toBeGreaterThanOrEqual(edge - 1e-6);
          expect(q.x + q.r).toBeLessThanOrEqual(room.W - edge + 1e-6);
          expect(q.y - q.r).toBeGreaterThanOrEqual(edge - 1e-6);
          expect(q.y + q.r).toBeLessThanOrEqual(room.floor + 1e-6);
          for (const r of room.parts.concat([hubRect(L)])) expect(distToRect(q.x, q.y, r)).toBeGreaterThanOrEqual(q.r - 1e-6);
          expect(sectorDistance(L.cx, L.cy, L.R, L.a0, L.a1, q.x, q.y)).toBeGreaterThanOrEqual(q.r);
          for (const o of L.subs) if (o !== q) expect(Math.hypot(q.x - o.x, q.y - o.y)).toBeGreaterThanOrEqual(q.r + o.r);
        }
      });

      it("gives the largest counter to the totaliser, with its drum window inside it", () => {
        expect(L.subs[0].kind).toBe("count");
        for (let i = 1; i < L.subs.length; i++) expect(L.subs[i].r).toBeLessThanOrEqual(L.subs[0].r);
        const q = L.subs[0];
        const win = q.win;
        expect(win).not.toBeNull();
        if (!win) return;
        for (const [x, y] of [
          [win[0], win[1]],
          [win[0] + win[2], win[1] + win[3]],
        ])
          expect(Math.hypot(x - q.x, y - q.y)).toBeLessThan(q.r);
      });
    });
  }

  it("turns the hands on the cover's centre in the centered place", () => {
    for (const id of ["player", "ambient", "ambient-side"] as LabLayoutId[]) {
      const { rects, room } = roomOf(id);
      const L = layoutDial(room);
      expect(L.open).toBe(false);
      expect(L.cx).toBeCloseTo(rects.cover[0] + rects.cover[2] / 2);
      expect(L.cy).toBeCloseTo(rects.cover[1] + rects.cover[3] / 2);
      expect(L.R).toBeGreaterThan(L.cv.half + 46 - 1e-6);
    }
  });

  it("opens upward from the anchor's foot in the corner place", () => {
    for (const id of ["player-corner", "ambient-anchor"] as LabLayoutId[]) {
      const { rects, room } = roomOf(id);
      const L = layoutDial(room);
      expect(L.open).toBe(true);
      expect(L.cx).toBeCloseTo(rects.cover[0] + rects.cover[2] / 2);
      expect(L.cy).toBeGreaterThan(rects.cover[1] + rects.cover[3] / 2);
      const mid = (L.a0 + L.a1) / 2;
      expect(Math.cos(mid)).toBeGreaterThan(0.5);
    }
  });

  it("follows a longer title, keeping the sector off it", () => {
    const long: VisRect[] = [
      [300, 450, 400, 28],
      [260, 484, 480, 60],
    ];
    const { room } = roomOf("player", long);
    const L = layoutDial(room);
    expect(sweep(L, room.parts).clear).toBeGreaterThan(-SLACK);
  });

  it("is the same on every run", () => {
    const { room } = roomOf("ambient-side");
    expect(layoutDial(room)).toEqual(layoutDial(room));
  });

  it("keeps the scale's zero pin just behind the sector's start", () => {
    const L = layoutDial(roomOf("ambient").room);
    expect(L.pinZ).toBeLessThan(L.z0);
    expect(L.pinZ).toBeGreaterThan(L.a0 - TAU / 360);
  });
});
