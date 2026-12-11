/*
 * The stage as the Canvas 2D concept mockups describe it, so a scene ported from one reads the geometry and
 * colours it was drawn against: CSS pixels with a top-left origin, colours in 0..255. A control group stays a
 * working part while it is faded out, so a chrome fade never re-lays a scene.
 */

// -- Local Imports --
import { stageRects } from "../stageRects";

// -- Type Imports --
import type { Frame, Kit, Rect } from "../kit";
import type { VisControlRole, VisCoverPlace, VisRect } from "../../../../../visRuntime/protocol";

export type MockRgb = [number, number, number];

export interface MockGeo {
  // The rect the scene frames on: the visible cover when centered, an invisible anchor in the corner place.
  cover: VisRect;
  radius: number;
  // The bounds of every text block, or an empty rect at the cover's centre when there is none.
  text: VisRect;
  // The stage beside the Player's hero column, where the queue sits; empty in ambient.
  avoid: VisRect[];
  place: VisCoverPlace;
  // The visible cover tile; the cover rect when the layout has none.
  tile: VisRect;
  tileRadius: number;
  hush: VisRect[];
  // The y of the element the scene rests on, or null.
  floor: number | null;
  mask: VisRect | null;
  controls: { role: VisControlRole; rect: VisRect }[];
}

export interface MockStage {
  w: number;
  h: number;
  dpr: number;
  layout: "player" | "ambient";
  light: 0 | 1;
  palette: MockRgb[];
  ground: MockRgb;
  geo: MockGeo;
}

function bounds(rects: VisRect[], fallback: VisRect): VisRect {
  if (rects.length === 0) return fallback;
  const x0 = Math.min(...rects.map((r) => r[0]));
  const y0 = Math.min(...rects.map((r) => r[1]));
  const x1 = Math.max(...rects.map((r) => r[0] + r[2]));
  const y1 = Math.max(...rects.map((r) => r[1] + r[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

export function mockStage(kit: Pick<Kit, "geo" | "size">, f: Pick<Frame, "light" | "ambient" | "palette" | "ground">): MockStage {
  const { geo, size } = kit;
  const { dpr } = size;
  const rects = stageRects(geo, size);
  const W = rects.width;
  const H = rects.height;
  const css = (r: Rect): VisRect => [r[0] / dpr, H - (r[1] + r[3]) / dpr, r[2] / dpr, r[3] / dpr];
  const mask = geo.mask ? css(geo.mask) : null;
  const avoid: VisRect[] = [];
  if (mask) {
    if (mask[0] > 0) avoid.push([0, 0, mask[0], H]);
    if (mask[0] + mask[2] < W) avoid.push([mask[0] + mask[2], 0, W - mask[0] - mask[2], H]);
  }
  const [cx, cy, cw, ch] = rects.cover;
  const p = f.palette;
  const palette = [0, 1, 2].map((i): MockRgb => [p[i * 3] * 255, p[i * 3 + 1] * 255, p[i * 3 + 2] * 255]);

  return {
    w: W,
    h: H,
    dpr,
    layout: f.ambient ? "ambient" : "player",
    light: f.light ? 1 : 0,
    palette,
    ground: [f.ground[0] * 255, f.ground[1] * 255, f.ground[2] * 255],
    geo: {
      cover: rects.cover,
      radius: rects.radius,
      text: bounds(rects.hush, [cx + cw / 2, cy + ch / 2, 0, 0]),
      avoid,
      place: rects.place,
      tile: rects.tile ?? rects.cover,
      tileRadius: rects.radius,
      hush: rects.hush,
      floor: geo.floor == null ? null : H - geo.floor / dpr,
      mask,
      controls: rects.controls.map((c) => ({ role: c.role, rect: c.rect })),
    },
  };
}
