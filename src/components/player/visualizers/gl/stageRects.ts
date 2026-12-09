/*
 * The stage geometry in the frame a Canvas 2D scene draws in: CSS pixels with a top-left origin. Beside
 * the cover and the text it lists the keep-outs, the parts of the stage a moving subject stays out from
 * under: the stage outside the Player's hero, the band below the floor, the visible cover art and the
 * control groups.
 */

// -- Type Imports --
import type { Geometry, Kit, Rect } from "./kit";
import type { VisControl, VisCoverPlace, VisRect } from "../../../../visRuntime/protocol";

export interface StageRects {
  width: number;
  height: number;
  // The rect the scene frames on: the visible cover when centered, an invisible anchor in the corner place.
  cover: VisRect;
  radius: number;
  coverShown: boolean;
  place: VisCoverPlace;
  tile: VisRect | null;
  // The text blocks, which a scene washes behind rather than avoids.
  hush: VisRect[];
  controls: VisControl[];
  keepOut: VisRect[];
}

// The room kept around the corner tile, whose shadow reaches past its edge.
const TILE_MARGIN = 12;

/** Converts the kit's geometry, for a backing of `size`, into CSS pixels with a top-left origin. */
export function stageRects(geo: Geometry, size: Kit["size"]): StageRects {
  const { dpr } = size;
  const width = size.w / dpr;
  const height = size.h / dpr;
  const css = (r: Rect): VisRect => [r[0] / dpr, height - (r[1] + r[3]) / dpr, r[2] / dpr, r[3] / dpr];
  const cover = css(geo.cover);
  const tile = geo.tile ? css(geo.tile) : null;

  const keepOut: VisRect[] = [];
  const keep = (x: number, y: number, w: number, h: number) => {
    if (w > 0 && h > 0) keepOut.push([x, y, w, h]);
  };
  if (geo.mask) {
    const [mx, my, mw, mh] = css(geo.mask);
    keep(0, 0, mx, height);
    keep(mx + mw, 0, width - mx - mw, height);
    keep(mx, 0, mw, my);
    keep(mx, my + mh, mw, height - my - mh);
  }
  if (geo.floor != null) {
    const floor = height - geo.floor / dpr;
    keep(0, floor, width, height - floor);
  }
  if (geo.coverShown) keepOut.push(cover);
  if (geo.place === "corner" && tile) {
    const m = TILE_MARGIN;
    keep(tile[0] - m, tile[1] - m, tile[2] + 2 * m, tile[3] + 2 * m);
  }
  // A faded control stays a keep-out, so a subject never drifts under where the controls come back.
  const controls = geo.controls.map((c): VisControl => ({ role: c.role, rect: css(c.rect), shown: c.shown }));
  for (const c of controls) keepOut.push(c.rect);

  return {
    width,
    height,
    cover,
    radius: geo.radius / dpr,
    coverShown: geo.coverShown,
    place: geo.place,
    tile,
    hush: geo.hush.map(css),
    controls,
    keepOut,
  };
}
