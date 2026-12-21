/*
 * The setting-out of Mosaic's floor in css px: where the emblema, the wheel, the borders and the plain fields lie on
 * a stage. With the cover in the middle it is the hub of the wheel, and the words below it stand on the same dark
 * mat. With the cover in the corner the floor has a hub of its own, a rosette in the largest circle the tile, the
 * words and the controls leave clear. Words beside a cover get a plain panel of their own.
 */

// -- Type Imports --
import type { MockStage } from "../../shared/mockStage";
import type { VisRect } from "../../../../../../visRuntime/protocol";

export interface FloorPlan {
  w: number;
  h: number;
  // The side of an ordinary floor stone; everything else is counted in it.
  u: number;
  corner: boolean;
  tile: VisRect;
  tileRad: number;
  // The plain mat the tile is set in, with the words when they stand close to it.
  mat: VisRect;
  // Plain panels for the words that stand away from the mat.
  panels: VisRect[];
  // The plain field at the foot, under the controls.
  foot: number;
  // The wheel: its centre, its hub and its rim.
  cx: number;
  cy: number;
  hub: number;
  rim: number;
  // Where the outer field starts: the rim, or past a second, larger ring of the wheel round a rosette.
  skirt: number;
  // Sectors of the wheel.
  sectors: number;
  // The twist's width, round the mat or round the hub.
  twist: number;
  // The chain of lozenges along the stage's edge, or 0 where it has no room.
  chain: number;
}

const right = (r: VisRect) => r[0] + r[2];
const foot = (r: VisRect) => r[1] + r[3];

export const growRect = (r: VisRect, x: number, y = x): VisRect => [r[0] - x, r[1] - y, r[2] + 2 * x, r[3] + 2 * y];

const union = (a: VisRect, b: VisRect): VisRect => {
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  return [x, y, Math.max(right(a), right(b)) - x, Math.max(foot(a), foot(b)) - y];
};

/** The gap between two rects, 0 when they meet. */
const gap = (a: VisRect, b: VisRect) =>
  Math.hypot(Math.max(0, b[0] - right(a), a[0] - right(b)), Math.max(0, b[1] - foot(a), a[1] - foot(b)));

/** Whether the visible tile is the small one in the corner, whatever the scene is asked to frame on. */
export const inCorner = (w: number, h: number, tile: VisRect) => right(tile) < w * 0.35 && foot(tile) < h * 0.4;

/** The largest circle clear of the rects, leaning toward the middle of the floor. */
export function hubCircle(w: number, h: number, keep: readonly VisRect[], margin: number): { x: number; y: number; r: number } {
  let best = { x: w / 2, y: h / 2, r: 40, s: -Infinity };
  for (let y = h * 0.3; y <= h * 0.7; y += 6) {
    for (let x = w * 0.35; x <= w * 0.72; x += 6) {
      let r = Math.min(y, h - y, x, w - x) - margin;
      for (const q of keep) r = Math.min(r, Math.hypot(Math.max(q[0] - x, 0, x - right(q)), Math.max(q[1] - y, 0, y - foot(q))) - margin);
      const s = r - 0.35 * Math.hypot(x - w / 2, y - h / 2);
      if (s > best.s) best = { x, y, r, s };
    }
  }
  return best;
}

export function planFloor(st: Pick<MockStage, "w" | "h" | "geo">): FloorPlan {
  const { w, h, geo } = st;
  const u = Math.min(15, Math.max(5.6, Math.sqrt(w * h) / 122));
  const tile = geo.tile;
  const corner = inCorner(w, h, tile);
  const line = geo.floor == null ? h : geo.floor;
  const base = Math.min(h, line - u * 1.6);
  const words = geo.hush.filter((r) => r[2] > 2 && r[3] > 2);

  let mat = growRect(tile, u * (corner ? 1.1 : 1.8));
  let away: VisRect[] = [];
  for (const r of [...words].sort((a, b) => gap(tile, a) - gap(tile, b))) {
    if (gap(mat, r) < (corner ? u * 5 : u * 7) && (corner || r[1] >= foot(tile) - 2 || foot(r) <= tile[1] + 2)) mat = union(mat, growRect(r, u * 1.7, u * 1.2));
    else away.push(r);
  }
  // Lines of one text block share one panel.
  for (let i = 0; i < away.length; i++) {
    for (let j = away.length - 1; j > i; j--) {
      if (gap(away[i], away[j]) < u * 5) {
        away[i] = union(away[i], away[j]);
        away = away.filter((_, k) => k !== j);
      }
    }
  }
  const panels = away.map((r) => growRect(r, u * 2.4, u * 2));

  const twist = u * (corner ? 6 : 7);
  const chain = u * 7;
  let cx = tile[0] + tile[2] / 2;
  let cy = tile[1] + tile[3] / 2;
  let hub = Math.min(tile[2], tile[3]) / 2;
  const far = Math.max(...[[0, 0], [w, 0], [0, base], [w, base]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
  let rim = Math.max(far * 0.74, hub * 1.9);
  if (corner) {
    const c = hubCircle(w, base, [growRect(mat, u * 2)], u * 1.5);
    cx = c.x;
    cy = c.y;
    rim = c.r;
    hub = rim * 0.36;
  }
  const room = corner ? 0 : Math.min(mat[1], mat[0], w - right(mat)) - twist - u * 4;
  return {
    w,
    h,
    u,
    corner,
    tile,
    tileRad: geo.tileRadius || 12,
    mat,
    panels,
    foot: base,
    cx,
    cy,
    hub,
    rim,
    skirt: corner ? rim * 1.62 : rim,
    sectors: corner ? 24 : 36,
    twist,
    chain: room > chain ? chain : 0,
  };
}
