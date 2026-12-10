// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { layoutTrain, trainRoom } from "./placement";
import { distToRect, rectGap } from "./shapes";
import { fitGeometry } from "../renderer";
import { stageRects } from "../stageRects";
import { LAB_LAYOUTS, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LAYOUTS: LabLayoutId[] = ["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"];
const AMBIENT: LabLayoutId[] = ["ambient", "ambient-side", "ambient-corner", "ambient-anchor"];
const CORNER: LabLayoutId[] = ["player-corner", "ambient-anchor"];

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
  return { rects, room: trainRoom(rects, mask, floor, AMBIENT.includes(id)) };
}

const inside = (r: VisRect, outer: VisRect) => outer[0] <= r[0] && outer[1] <= r[1] && outer[0] + outer[2] >= r[0] + r[2] && outer[1] + outer[3] >= r[1] + r[3];

describe("trainRoom", () => {
  it("counts the Player's control groups as one row and keeps ambient's apart", () => {
    const player = roomOf("player");
    expect(player.room.controls).toHaveLength(1);
    for (const c of player.rects.controls) expect(inside(c.rect, player.room.controls[0])).toBe(true);
    const ambient = roomOf("ambient-side");
    expect(ambient.room.controls).toHaveLength(ambient.rects.controls.length);
  });

  it("sees the queue beside the Player's hero", () => {
    const { room } = roomOf("player");
    expect(room.strips.some((r) => inside([845, 100, 150, 400], r))).toBe(true);
  });
});

describe("layoutTrain", () => {
  for (const id of LAYOUTS) {
    describe(id, () => {
      const { rects, room } = roomOf(id);
      const L = layoutTrain(room);

      it("keeps every front gear off the controls and the other words", () => {
        expect(L.front.length).toBeGreaterThan(1);
        for (const r of rects.controls) expect(L.keepOff.some((k) => inside(r.rect, k))).toBe(true);
        for (const g of L.front.slice(1)) for (const r of L.keepOff) expect(distToRect(g.x, g.y, r)).toBeGreaterThanOrEqual(g.ra + 8 - 1e-6);
      });

      it("keeps the front gears clear of each other and of the click", () => {
        for (let i = 0; i < L.front.length; i++) {
          const a = L.front[i];
          for (let j = i + 1; j < L.front.length; j++) {
            const b = L.front[j];
            if (b.parent === a || a.parent === b) continue;
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.ra + b.ra);
          }
          if (i > 0) expect(Math.hypot(a.x - L.pawl.px, a.y - L.pawl.py)).toBeGreaterThanOrEqual(a.ra + 18 * L.mu - 1e-6);
        }
      });

      it("meshes each child on its parent's pitch circle", () => {
        for (const g of L.front.concat(L.mid, L.far)) {
          if (!g.parent) continue;
          expect(Math.hypot(g.x - g.parent.x, g.y - g.parent.y)).toBeCloseTo(g.r + g.parent.r, 6);
        }
      });
    });
  }

  it("roots the ring on the cover in the centered place, its bore clear of the art", () => {
    for (const id of ["player", "ambient", "ambient-side", "ambient-corner"] as LabLayoutId[]) {
      const { rects, room } = roomOf(id);
      const L = layoutTrain(room);
      expect(L.corner).toBe(false);
      expect(L.hx).toBeCloseTo(rects.cover[0] + rects.cover[2] / 2);
      expect(L.hy).toBeCloseTo(rects.cover[1] + rects.cover[3] / 2);
      const [x, y, w, h] = rects.cover;
      for (const [px, py] of [
        [x + rects.radius, y],
        [x + w, y + h - rects.radius],
      ])
        expect(Math.hypot(px - L.hx, py - L.hy)).toBeLessThan(L.bore);
    }
  });

  it("puts the bridge plate under the title in the centered place, keeping arbors off it", () => {
    const { rects, room } = roomOf("ambient-side");
    const L = layoutTrain(room);
    const plate = L.plate;
    expect(plate).not.toBeNull();
    if (!plate) return;
    expect(inside(rects.hush[0], plate)).toBe(true);
    for (const g of L.front.slice(1)) {
      const inPlate = g.x > plate[0] && g.x < plate[0] + plate[2] && g.y > plate[1] && g.y < plate[1] + plate[3];
      expect(inPlate).toBe(false);
    }
  });

  for (const id of CORNER) {
    describe(`${id} corner place`, () => {
      const { rects, room } = roomOf(id);
      const L = layoutTrain(room);
      const tile = rects.tile;

      it("screws the tile into the bridge plate with the words beside it", () => {
        expect(L.corner).toBe(true);
        expect(L.bore).toBe(0);
        const plate = L.plate;
        expect(plate && tile).toBeTruthy();
        if (!plate || !tile) return;
        expect(inside(tile, plate)).toBe(true);
        for (const r of rects.hush) if (rectGap(tile, r) < 48) expect(inside(r, plate)).toBe(true);
      });

      it("sets the great wheel clear of the plate, the controls, the queue and the floor", () => {
        const plate = L.plate;
        if (!plate) throw new Error("no plate");
        const ra = L.R0 + 2 * L.mu;
        expect(distToRect(L.hx, L.hy, plate)).toBeGreaterThanOrEqual(ra);
        for (const r of room.controls.concat(room.strips)) expect(distToRect(L.hx, L.hy, r)).toBeGreaterThanOrEqual(ra);
        if (room.floor != null) expect(L.hy + ra).toBeLessThanOrEqual(room.floor);
      });

      it("keeps every other front gear off the plate", () => {
        const plate = L.plate;
        if (!plate) throw new Error("no plate");
        for (const g of L.front.slice(1)) expect(distToRect(g.x, g.y, plate)).toBeGreaterThanOrEqual(g.ra + 6 - 1e-6);
      });

      it("pivots the click clear of the plate and the working parts", () => {
        const plate = L.plate;
        if (!plate) throw new Error("no plate");
        for (const r of [plate, ...L.keepOff]) expect(distToRect(L.pawl.px, L.pawl.py, r)).toBeGreaterThan(14 * L.mu);
      });
    });
  }

  it("wraps round a lyric box in the middle of the corner place, keeping off it", () => {
    const layout = LAB_LAYOUTS["ambient-anchor"];
    const lyrics: VisRect = [340, 300, 600, 220];
    const { room } = roomOf("ambient-anchor", [...layout.hush, lyrics]);
    const L = layoutTrain(room);
    expect(L.keepOff).toContainEqual(lyrics);
    const ra = L.R0 + 2 * L.mu;
    expect(distToRect(L.hx, L.hy, lyrics)).toBeGreaterThanOrEqual(ra);
    for (const g of L.front.slice(1)) expect(distToRect(g.x, g.y, lyrics)).toBeGreaterThanOrEqual(g.ra + 8 - 1e-6);
  });

  it("is the same on every run", () => {
    const { room } = roomOf("ambient-anchor");
    const a = layoutTrain(room);
    const b = layoutTrain(room);
    expect(b.front.map((g) => [g.x, g.y, g.N, g.metal])).toEqual(a.front.map((g) => [g.x, g.y, g.N, g.metal]));
    expect([b.hx, b.hy, b.N0]).toEqual([a.hx, a.hy, a.N0]);
  });
});
