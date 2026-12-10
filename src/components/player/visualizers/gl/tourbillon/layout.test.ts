// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { layoutTourbillon, tourbillonRoom } from "./layout";
import { distToRect } from "./shapes";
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
  return { rects, room: tourbillonRoom(rects, mask, AMBIENT.includes(id)) };
}

const inside = (r: VisRect, outer: VisRect) => outer[0] <= r[0] && outer[1] <= r[1] && outer[0] + outer[2] >= r[0] + r[2] && outer[1] + outer[3] >= r[1] + r[3];

describe("tourbillonRoom", () => {
  it("counts the Player's control groups as one row and keeps ambient's apart", () => {
    const player = roomOf("player");
    expect(player.room.controls).toHaveLength(1);
    for (const c of player.rects.controls) expect(inside(c.rect, player.room.controls[0])).toBe(true);
    const ambient = roomOf("ambient-side");
    expect(ambient.room.controls).toHaveLength(ambient.rects.controls.length);
  });

  it("sees the queue beside the Player's hero as glass", () => {
    const { room } = roomOf("player");
    expect(room.glass.some((r) => inside([845, 100, 150, 400], r))).toBe(true);
    expect(roomOf("ambient").room.glass).toHaveLength(0);
  });

  it("takes the title as the text block nearest the cover and the rest as other blocks", () => {
    const { rects, room } = roomOf("player");
    expect(room.title).not.toBeNull();
    expect(room.others).toHaveLength(rects.hush.length - 1);
  });

  it("takes the title block beside the corner tile, never a lyric box mid-stage", () => {
    const player = roomOf("player-corner");
    expect(player.room.title).toEqual(player.rects.hush[1]);
    const lyrics: VisRect = [340, 300, 600, 220];
    const karaoke = roomOf("ambient-anchor", [...LAB_LAYOUTS["ambient-anchor"].hush, lyrics]);
    expect(karaoke.room.title).toEqual(karaoke.rects.hush[0]);
    expect(karaoke.room.others).toContainEqual(lyrics);
  });
});

describe("layoutTourbillon", () => {
  for (const id of LAYOUTS) {
    describe(id, () => {
      const { rects, room } = roomOf(id);
      const L = layoutTourbillon(room);
      const words = rects.hush;

      it("keeps the cage off the controls, the words and the cover", () => {
        for (const c of rects.controls) expect(distToRect(L.C[0], L.C[1], c.rect)).toBeGreaterThanOrEqual(L.R);
        for (const r of words) expect(distToRect(L.C[0], L.C[1], r)).toBeGreaterThanOrEqual(L.R);
        expect(distToRect(L.C[0], L.C[1], L.cv)).toBeGreaterThanOrEqual(L.R);
      });

      it("keeps the cage wholly on stage", () => {
        expect(L.C[0] - L.R).toBeGreaterThanOrEqual(0);
        expect(L.C[1] - L.R).toBeGreaterThanOrEqual(0);
        expect(L.C[0] + L.R).toBeLessThanOrEqual(rects.width);
        expect(L.C[1] + L.R).toBeLessThanOrEqual(rects.height);
      });

      it("sets the barrel apart from the cage", () => {
        expect(Math.hypot(L.B[0] - L.C[0], L.B[1] - L.C[1])).toBeGreaterThanOrEqual(L.R * 1.3 + L.Rb * 1.4 - 1e-6);
      });

      it("clears the words and the controls with the barrel and both wheels", () => {
        const parts: [number, number, number][] = [
          [L.B[0], L.B[1], L.Rb],
          [L.P1[0], L.P1[1], L.r1],
          [L.P2[0], L.P2[1], L.r2 * 0.6],
        ];
        const blocks = rects.hush.concat(rects.controls.map((c) => c.rect));
        for (const [x, y, r] of parts) for (const b of blocks) expect(distToRect(x, y, b)).toBeGreaterThanOrEqual(r);
      });

      it("lays a rest under every control", () => {
        for (const c of rects.controls) expect(L.rests.some((r) => inside(c.rect, r))).toBe(true);
      });
    });
  }

  for (const id of CORNER) {
    describe(`${id} corner place`, () => {
      const { rects, room } = roomOf(id);
      const L = layoutTourbillon(room);
      const tile = rects.tile;

      it("takes the middle, no larger than the anchor allows and clear of the tile", () => {
        expect(L.corner).toBe(true);
        expect(L.R).toBeLessThanOrEqual(Math.max(56, Math.min(rects.cover[2], rects.cover[3]) * 0.44) + 1e-6);
        if (!tile) throw new Error("no tile");
        expect(distToRect(L.C[0], L.C[1], tile)).toBeGreaterThanOrEqual(L.R);
        const midX = Math.abs(L.C[0] - rects.width / 2);
        expect(midX).toBeLessThan(rects.width * 0.25);
      });

    });
  }

  it("sits above a lyric box in the middle of the corner place, keeping off it", () => {
    const layout = LAB_LAYOUTS["ambient-anchor"];
    const lyrics: VisRect = [340, 300, 600, 220];
    const { room } = roomOf("ambient-anchor", [...layout.hush, lyrics]);
    const L = layoutTourbillon(room);
    expect(distToRect(L.C[0], L.C[1], lyrics)).toBeGreaterThanOrEqual(L.R);
    expect(L.rests).toContainEqual(lyrics);
  });

  it("is the same on every run", () => {
    const { room } = roomOf("ambient-anchor");
    const a = layoutTourbillon(room);
    const b = layoutTourbillon(room);
    expect([b.C, b.R, b.B, b.Rb, b.P1, b.P2]).toEqual([a.C, a.R, a.B, a.Rb, a.P1, a.P2]);
  });
});
