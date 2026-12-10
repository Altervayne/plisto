/*
 * Where the Tourbillon lies: the aperture and its cage, the barrel, and the two train wheels between them. Pure, in
 * CSS pixels with a top-left origin.
 *
 * The cage takes the spot with the most clearance from the cover, the title, the controls and the other text
 * blocks. The stage outside the Player's hero, the queue beside it included, is frosted glass the cage may tuck a
 * little way under; nothing else is. The barrel goes where it, its bridge and both wheels clear the words and the
 * controls. In the corner place the middle of the stage is free, so the cage is drawn toward the anchor and grows
 * to the room it finds there, up to 0.44 of the anchor's side, and the train bridge needs a clear line to it.
 */

// -- Local Imports --
import { clampTo, distToRect, grow, rotVec } from "./shapes";

// -- Type Imports --
import type { Vec } from "./shapes";
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** What the layout reads from the stage. */
export interface TourbillonRoom {
  W: number;
  H: number;
  // The rect the scene frames on: the cover, or the anchor in the corner place.
  cover: VisRect;
  corner: boolean;
  tile: VisRect | null;
  // The title block, and every other text block (the source label, a lyric box).
  title: VisRect | null;
  others: VisRect[];
  // The controls, one rect for the Player's row or one per group in ambient.
  controls: VisRect[];
  // The stage outside the Player's hero, the queue beside it included: frosted glass.
  glass: VisRect[];
}

export interface TourbillonLayout {
  corner: boolean;
  // The cage's centre and radius; the aperture's bevel reaches 1.26 R.
  C: Vec;
  R: number;
  // The barrel's centre and radius.
  B: Vec;
  Rb: number;
  // The two train wheels between the barrel and the cage.
  P1: Vec;
  P2: Vec;
  r1: number;
  r2: number;
  // The unit vector from the barrel to the cage, and the bridge across the aperture.
  u: Vec;
  bar: Vec;
  // The cover (or the grown tile) the glints keep off.
  cv: VisRect;
  title: VisRect | null;
  // The working parts that get a calm rest under them.
  rests: VisRect[];
}

// A panel taller than this share of the stage is glass.
const GLASS_SHARE = 0.45;
const GRID_X = 28;
const GRID_Y = 18;
// The share of the anchor's side the corner cage may take.
const CORNER_CAP = 0.44;
// A text block whose left edge lies this close to the corner tile sits beside it.
const NEAR_TILE = 48;

const real = (r: VisRect) => r[2] > 1 && r[3] > 1;

/**
 * The title block: in the corner place the tallest text block beside the tile, so a lyric box mid-stage is never
 * taken for it; otherwise the hush rect nearest the cover rect's centre.
 */
export function tourbillonTitle(rects: StageRects): VisRect | null {
  const tile = rects.tile;
  if (rects.place === "corner" && tile) {
    const beside = rects.hush.filter((r) => real(r) && distToRect(r[0], r[1] + r[3] / 2, tile) < NEAR_TILE);
    if (beside.length) return beside.reduce((a, r) => (r[3] > a[3] ? r : a));
  }
  const cx = rects.cover[0] + rects.cover[2] / 2;
  const cy = rects.cover[1] + rects.cover[3] / 2;
  let best: VisRect | null = null;
  let bestD = Infinity;
  for (const r of rects.hush) {
    if (!real(r)) continue;
    const d = Math.hypot(r[0] + r[2] / 2 - cx, r[1] + r[3] / 2 - cy);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** Reads the room from the stage. The Player's control groups share one row, so they count as one part there. */
export function tourbillonRoom(rects: StageRects, mask: VisRect | null, ambient: boolean): TourbillonRoom {
  const W = rects.width;
  const H = rects.height;
  const groups = rects.controls.map((c) => c.rect).filter(real);
  let controls = groups;
  if (!ambient && groups.length > 1) {
    const x0 = Math.min(...groups.map((r) => r[0]));
    const y0 = Math.min(...groups.map((r) => r[1]));
    const x1 = Math.max(...groups.map((r) => r[0] + r[2]));
    const y1 = Math.max(...groups.map((r) => r[1] + r[3]));
    controls = [[x0, y0, x1 - x0, y1 - y0]];
  }
  const glass: VisRect[] = [];
  if (mask) {
    const [mx, my, mw, mh] = mask;
    const strips: VisRect[] = [
      [0, 0, mx, H],
      [mx + mw, 0, W - mx - mw, H],
      [mx, 0, mw, my],
      [mx, my + mh, mw, H - my - mh],
    ];
    for (const r of strips) if (real(r)) glass.push(r);
  }
  const title = tourbillonTitle(rects);
  return {
    W,
    H,
    cover: rects.cover,
    corner: rects.place === "corner",
    tile: rects.tile,
    title,
    others: rects.hush.filter((r) => real(r) && r !== title),
    controls,
    glass,
  };
}

interface Train {
  u: Vec;
  P1: Vec;
  P2: Vec;
  r1: number;
  r2: number;
}

/** Lays out the cage, the barrel and the train. The same room always gives the same layout. */
export function layoutTourbillon(room: TourbillonRoom): TourbillonLayout {
  const { W, H, corner } = room;
  const cv = corner ? grow(room.tile ?? room.cover, 16) : room.cover;
  const tx = room.title;
  const solid = room.controls.concat(room.others);
  if (corner) for (const r of [...(tx ? [tx] : []), ...room.others]) solid.push(grow(r, 18));
  const glass = room.glass;
  const anc: Vec = [room.cover[0] + room.cover[2] / 2, room.cover[1] + room.cover[3] / 2];
  const cap = Math.min(room.cover[2], room.cover[3]) * CORNER_CAP;
  const pull = (x: number, y: number) => (corner ? 0.3 * Math.hypot(x - anc[0], y - anc[1]) : 0);

  const clear = (x: number, y: number) => {
    let d = distToRect(x, y, cv);
    if (tx) d = Math.min(d, distToRect(x, y, tx));
    for (const r of solid) d = Math.min(d, distToRect(x, y, r));
    for (const r of glass) {
      const under = x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
      d = Math.min(d, under ? -1e3 : distToRect(x, y, r) + 100);
    }
    return d;
  };
  const grid = (fn: (x: number, y: number) => void) => {
    for (let i = 0; i <= GRID_X; i++) for (let j = 0; j <= GRID_Y; j++) fn((W * i) / GRID_X, H * (0.06 + (0.88 * j) / GRID_Y));
  };

  let best = { x: W / 2, y: H / 2, R: 0, sc: -Infinity };
  grid((x, y) => {
    const R = Math.min(clear(x, y) * 0.78, H * 0.42, W * 0.3, corner ? cap : Infinity);
    const edge = Math.min(x, W - x, y, H - y);
    const sc = R - Math.max(0, 1.05 * R - edge) * 1.6 + (x / W) * 3 - pull(x, y);
    if (sc > best.sc) best = { x, y, R, sc };
  });
  const R = Math.max(best.R, 56);
  const C: Vec = [best.x, best.y];

  // The train from a barrel spot to the cage: the two wheels between them and the line of the barrel bridge.
  const train = (B: Vec, Rb: number): Train => {
    const dBC = Math.hypot(C[0] - B[0], C[1] - B[1]) || 1;
    const u: Vec = [(C[0] - B[0]) / dBC, (C[1] - B[1]) / dBC];
    let r1 = clampTo(dBC * 0.2, 30, Rb * 0.9);
    const o1 = rotVec(u, 0.5);
    const P1: Vec = [B[0] + o1[0] * (Rb + r1 * 0.2), B[1] + o1[1] * (Rb + r1 * 0.2)];
    const d1 = Math.hypot(P1[0] - C[0], P1[1] - C[1]) || 1;
    const r2 = clampTo((d1 - R * 1.1) * 0.45, 22, R * 0.6);
    const o2 = rotVec([(P1[0] - C[0]) / d1, (P1[1] - C[1]) / d1], -0.35);
    const P2: Vec = [C[0] + o2[0] * (R * 1.1 + r2 - 5), C[1] + o2[1] * (R * 1.1 + r2 - 5)];
    r1 = clampTo(Math.hypot(P1[0] - P2[0], P1[1] - P2[1]) - r2 * 0.22, 24, Rb * 1.2);
    return { u, P1, P2, r1, r2 };
  };

  type Spot = { x: number; y: number; Rb: number; sc: number };
  const cands: Spot[] = [];
  grid((x, y) => {
    const d = Math.hypot(x - C[0], y - C[1]);
    const Rb = Math.min(clear(x, y) * 0.85, R * 0.95, H * 0.3);
    const edge = Math.min(x, W - x, y, H - y);
    if (Rb < 30 || d < R * 1.3 + Rb * 1.4) return;
    // In the corner place a large text block can lie between the two, so the train bridge must find a clear line.
    if (corner) {
      for (let k = 1; k < 16; k++) {
        const q = k / 16;
        if (clear(C[0] + (x - C[0]) * q, C[1] + (y - C[1]) * q) < 36) return;
      }
    }
    cands.push({ x, y, Rb, sc: Rb * 0.7 + d * 0.2 - Math.max(0, 0.3 * Rb - edge) * 1.2 });
  });
  // The barrel bridge and both train wheels must also keep off the working parts. The best spot that keeps them
  // all off wins, then the best that keeps the wheels off, then the one whose wheels come nearest.
  cands.sort((p, q) => q.sc - p.sc);
  // A bridge end under the glass runs out of sight, as off the stage.
  const offStage = (x: number, y: number) => x < 0 || x > W || y < 0 || y > H || glass.some((r) => distToRect(x, y, r) === 0);
  const margins = (q: Spot): [number, number] => {
    const t = train([q.x, q.y], q.Rb);
    const n: Vec = [-t.u[1], t.u[0]];
    const wheels = Math.min(clear(t.P1[0], t.P1[1]) - t.r1 - 8, clear(t.P2[0], t.P2[1]) - t.r2 * 0.6);
    let ends = Infinity;
    for (const sg of [1, -1]) {
      const ex = q.x + sg * n[0] * q.Rb * 1.35;
      const ey = q.y + sg * n[1] * q.Rb * 1.35;
      if (!offStage(ex, ey)) ends = Math.min(ends, clear(ex, ey) - 20);
    }
    return [wheels, ends];
  };
  const scored = cands.map((q) => ({ q, m: margins(q) }));
  const bb =
    scored.find((c) => c.m[0] > 0 && c.m[1] > 0)?.q ??
    scored.find((c) => c.m[0] > 0)?.q ??
    scored.reduce<{ q: Spot; m: [number, number] } | null>((a, c) => (!a || c.m[0] > a.m[0] ? c : a), null)?.q;
  const spot: Spot = bb ?? { x: W - C[0], y: H - C[1], Rb: R * 0.6, sc: 0 };
  const B: Vec = [spot.x, spot.y];
  const { u, P1, P2, r1, r2 } = train(B, spot.Rb);
  const rests = room.controls.concat(room.others).filter((r) => r[3] < H * GLASS_SHARE);

  return { corner, C, R, B, Rb: spot.Rb, P1, P2, r1, r2, u, bar: rotVec(u, 1.15), cv, title: tx, rests };
}
