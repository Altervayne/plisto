// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { layoutMusicBox, musicRoom, trackR } from "./layout";
import { distToRect } from "./shapes";
import { fitGeometry } from "../renderer";
import { stageRects } from "../stageRects";
import { LAB_LAYOUTS, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { MusicLayout } from "./layout";
import type { VisRect } from "../../../../../visRuntime/protocol";

const LAYOUTS: LabLayoutId[] = ["player", "player-corner", "ambient", "ambient-side", "ambient-corner", "ambient-anchor"];
const AMBIENT: LabLayoutId[] = ["ambient", "ambient-side", "ambient-corner", "ambient-anchor"];
const CORNER: LabLayoutId[] = ["player-corner", "ambient-anchor"];
const LYRICS: VisRect = [340, 300, 600, 220];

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
  return { rects, room: musicRoom(rects, mask, floor, AMBIENT.includes(id)) };
}

/** Points along the bridge's line, from the label's rim to the last track. */
function bridgePoints(L: MusicLayout): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < L.N; i++) {
    const r = trackR(L, i);
    pts.push([L.cx + Math.cos(L.A) * r, L.cy + Math.sin(L.A) * r]);
  }
  return pts;
}

describe("musicRoom", () => {
  it("counts the Player's control groups as one row and keeps ambient's apart", () => {
    const player = roomOf("player");
    expect(player.room.controls).toHaveLength(1);
    const ambient = roomOf("ambient-side");
    expect(ambient.room.controls).toHaveLength(ambient.rects.controls.length);
  });

  it("takes the title block beside the corner tile, never a lyric box mid-stage", () => {
    const player = roomOf("player-corner");
    expect(player.room.title).toEqual(player.rects.hush[1]);
    const karaoke = roomOf("ambient-anchor", [...LAB_LAYOUTS["ambient-anchor"].hush, LYRICS]);
    expect(karaoke.room.title).toEqual(karaoke.rects.hush[0]);
  });
});

describe("layoutMusicBox", () => {
  for (const id of LAYOUTS) {
    describe(id, () => {
      const { rects, room } = roomOf(id);
      const L = layoutMusicBox(room);

      it("runs the bridge clear of the title, the controls and the queue", () => {
        const blocks = [...rects.hush, ...rects.controls.map((c) => c.rect), ...room.strips];
        for (const [x, y] of bridgePoints(L)) for (const b of blocks) expect(distToRect(x, y, b)).toBeGreaterThan(0);
      });

      it("keeps the governor to ambient, on stage and clear of every working part", () => {
        if (!AMBIENT.includes(id)) {
          expect(L.gov).toBeNull();
          return;
        }
        const G = L.gov;
        if (!G) return;
        expect(G.D).toBeGreaterThan(L.R);
        expect(G.gx).toBeGreaterThan(0);
        expect(G.gy).toBeGreaterThan(0);
        expect(G.gx).toBeLessThan(rects.width);
        expect(G.gy).toBeLessThan(rects.height);
        for (const r of [...rects.hush, ...rects.controls.map((c) => c.rect)]) expect(distToRect(G.gx, G.gy, r)).toBeGreaterThan(G.Lv);
      });

      it("lays a rest under every control", () => {
        const inside = (r: VisRect, o: VisRect) => o[0] <= r[0] && o[1] <= r[1] && o[0] + o[2] >= r[0] + r[2] && o[1] + o[3] >= r[1] + r[3];
        for (const c of rects.controls) expect(L.rests.some((r) => inside(c.rect, r))).toBe(true);
      });
    });
  }

  it("centres the disc on the cover when the cover is shown", () => {
    const { rects, room } = roomOf("ambient-side");
    const L = layoutMusicBox(room);
    expect(L.corner).toBe(false);
    expect(L.cx).toBeCloseTo(rects.cover[0] + rects.cover[2] / 2);
    expect(L.cy).toBeCloseTo(rects.cover[1] + rects.cover[3] / 2);
    expect(L.r0).toBeGreaterThan(rects.cover[2] / 2);
  });

  it("finds open bed for the governor beside the whole disc in the ambient corner place", () => {
    const L = layoutMusicBox(roomOf("ambient-anchor").room);
    expect(L.gov).not.toBeNull();
  });

  for (const id of CORNER) {
    describe(`${id} corner place`, () => {
      const { rects, room } = roomOf(id);
      const L = layoutMusicBox(room);

      it("lays the whole disc on the bed, no larger than the cap, its spindle off the tile and the words", () => {
        expect(L.corner).toBe(true);
        expect(L.R).toBeLessThanOrEqual(Math.max(120, Math.min(rects.width, rects.height) * 0.52) + 1e-6);
        if (!rects.tile) throw new Error("no tile");
        expect(distToRect(L.cx, L.cy, rects.tile)).toBeGreaterThan(L.r0);
        for (const r of rects.hush) expect(distToRect(L.cx, L.cy, r)).toBeGreaterThan(L.r0);
      });

      it("keeps the bridge on the disc", () => {
        expect(L.r0 + L.span + 18).toBeLessThanOrEqual(L.R);
      });
    });
  }

  it("lets a lyric box mid-stage lie over the disc, with the spindle and the bridge well off it", () => {
    const { room } = roomOf("ambient-anchor", [...LAB_LAYOUTS["ambient-anchor"].hush, LYRICS]);
    const L = layoutMusicBox(room);
    expect(L.far).toContainEqual(LYRICS);
    expect(distToRect(L.cx, L.cy, LYRICS)).toBeGreaterThan(124);
    for (const [x, y] of bridgePoints(L)) expect(distToRect(x, y, LYRICS)).toBeGreaterThan(0);
  });

  it("is the same on every run", () => {
    const { room } = roomOf("ambient-anchor");
    const a = layoutMusicBox(room);
    const b = layoutMusicBox(room);
    expect([b.cx, b.cy, b.R, b.A, b.span, b.N, b.gov]).toEqual([a.cx, a.cy, a.R, a.A, a.span, a.N, a.gov]);
  });
});
