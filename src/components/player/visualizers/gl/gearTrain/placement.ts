/*
 * Where the Gear Train lies: the hub and its ring or great wheel, the bridge plate under the title, the working
 * parts the front train keeps off, the click's pivot, and the three trains themselves. Pure, in CSS pixels with a
 * top-left origin.
 *
 * Centered, the brass train roots on a ring gear round the cover. In the corner place no ring is needed: the root
 * is a whole great wheel set where its rim keeps the most room from the bridge plate (the tile and the words beside
 * it), the other text blocks, the controls, the queue and the floor, drawn a little toward the anchor so it holds
 * the middle when the middle is free.
 */

// -- Local Imports --
import { buildTrain } from "./train";
import { clampTo, distToRect, grow, rectGap, seeded, union } from "./shapes";

// -- Type Imports --
import type { Gear } from "./train";
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** What the layout reads from the stage. */
export interface TrainRoom {
  W: number;
  H: number;
  // The rect the train frames on: the cover, or the anchor in the corner place.
  cover: VisRect;
  radius: number;
  corner: boolean;
  tile: VisRect | null;
  // The title block (centered) and every text block.
  title: VisRect | null;
  hush: VisRect[];
  // The controls, one rect for the Player's row or one per group in ambient.
  controls: VisRect[];
  // The stage outside the mask: the queue beside the Player's hero.
  strips: VisRect[];
  // The seek bar's top edge, or null.
  floor: number | null;
}

/** The click's pivot beside the root's teeth, at angle `a` of the root. */
export interface Pawl {
  a: number;
  px: number;
  py: number;
}

export interface TrainLayout {
  corner: boolean;
  hx: number;
  hy: number;
  // The ring's bore round the cover; 0 for the corner place's great wheel.
  bore: number;
  mu: number;
  N0: number;
  R0: number;
  // Beyond Rc from the hub the front train runs off the clutch, sliding `shift` out of mesh when it is open.
  Rc: number;
  shift: number;
  plate: VisRect | null;
  // The working parts the front train keeps off, each with a calm rest under it.
  keepOff: VisRect[];
  pawl: Pawl;
  front: Gear[];
  mid: Gear[];
  far: Gear[];
  pinions: Gear[];
  midMu: number;
  farMu: number;
}

// Text blocks within this gap of the corner tile join it on the bridge plate.
const NEAR_TILE = 48;
const FRONT_COUNTS = [8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 56, 64];
const MID_COUNTS = [8, 9, 10, 12, 14, 16, 20, 24, 30];
const FAR_COUNTS = [18, 22, 26, 32, 40, 52, 64];
const SEED = 90210;

/** The hush rect nearest the cover rect's centre: the title block. */
export function trainTitle(rects: StageRects): VisRect | null {
  const cx = rects.cover[0] + rects.cover[2] / 2;
  const cy = rects.cover[1] + rects.cover[3] / 2;
  let best: VisRect | null = null;
  let bestD = Infinity;
  for (const r of rects.hush) {
    const d = Math.hypot(r[0] + r[2] / 2 - cx, r[1] + r[3] / 2 - cy);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** Reads the room from the stage. The Player's control groups share one row, so they count as one part there. */
export function trainRoom(rects: StageRects, mask: VisRect | null, floor: number | null, ambient: boolean): TrainRoom {
  const W = rects.width;
  const H = rects.height;
  const groups = rects.controls.map((c) => c.rect).filter((r) => r[2] > 1 && r[3] > 1);
  const controls = ambient || groups.length < 2 ? groups : [union(groups)];
  const strips: VisRect[] = [];
  if (mask) {
    const [mx, my, mw, mh] = mask;
    const all: VisRect[] = [
      [0, 0, mx, H],
      [mx + mw, 0, W - mx - mw, H],
      [mx, 0, mw, my],
      [mx, my + mh, mw, H - my - mh],
    ];
    for (const r of all) if (r[2] > 1 && r[3] > 1) strips.push(r);
  }
  return {
    W,
    H,
    cover: rects.cover,
    radius: rects.radius,
    corner: rects.place === "corner",
    tile: rects.tile,
    title: trainTitle(rects),
    hush: rects.hush.filter((r) => r[2] > 1 && r[3] > 1),
    controls,
    strips,
    floor,
  };
}

interface CornerPlan {
  hx: number;
  hy: number;
  N0: number;
  plate: VisRect;
  far: VisRect[];
}

/**
 * The corner place: the bridge plate holding the tile and the words beside it, the other text blocks, and the
 * great wheel's arbor and size. The wheel may run off an edge by about half its radius, never under a working part.
 */
function cornerPlan(room: TrainRoom, mu: number, R0max: number): CornerPlan {
  const { W, H } = room;
  const tile = room.tile ?? room.cover;
  const near = room.hush.filter((r) => rectGap(tile, r) < NEAR_TILE);
  const far = room.hush.filter((r) => rectGap(tile, r) >= NEAR_TILE);
  const plate = union([grow(tile, 12, 12), ...near.map((r) => grow(r, 30, 12))]);
  const solid: VisRect[] = [plate, ...far.map((r) => grow(r, 18, 14)), ...room.controls.concat(room.strips).map((r) => grow(r, 14, 10))];
  if (room.floor != null) solid.push([0, room.floor - 8, W, H]);
  const [ax, ay, aw, ah] = room.cover;
  const acx = ax + aw / 2;
  const acy = ay + ah / 2;
  const roomAt = (x: number, y: number) => {
    let d = Math.min(x, W - x, y, H - y) * 2.2 + 30;
    for (const r of solid) d = Math.min(d, distToRect(x, y, r));
    return d;
  };
  let best = { x: acx, y: acy, rm: 0, sc: -Infinity };
  for (let i = 0; i <= 48; i++) {
    for (let j = 0; j <= 30; j++) {
      const x = (W * i) / 48;
      const y = (H * j) / 30;
      const rm = roomAt(x, y);
      const sc = Math.min(rm, R0max) - 0.3 * Math.hypot(x - acx, y - acy);
      if (sc > best.sc) best = { x, y, rm, sc };
    }
  }
  const N0 = Math.max(30, Math.round(Math.min(best.rm - 3 * mu, R0max) / mu));
  return { hx: best.x, hy: best.y, N0, plate, far };
}

/** The click's pivot: at the upper left of the root, toward the light; in the corner place, the nearest clear spot. */
function placePawl(room: TrainRoom, hx: number, hy: number, R0: number, mu: number, blocks: VisRect[] | null): Pawl {
  const at = (a: number): [number, number] => [hx + Math.cos(a - 0.2) * (R0 + 15 * mu), hy + Math.sin(a - 0.2) * (R0 + 15 * mu)];
  let a = -2.2;
  if (blocks) {
    const { W, H } = room;
    const ok = (q: number) => {
      const [px, py] = at(q);
      return px > 20 && py > 20 && px < W - 20 && py < H - 20 && blocks.every((r) => distToRect(px, py, r) > 14 * mu);
    };
    for (let i = 0; i < 24 && !ok(a); i++) a = -2.2 + (i % 2 ? 1 : -1) * Math.ceil((i + 1) / 2) * 0.26;
  }
  const [px, py] = at(a);
  return { a, px, py };
}

/** Lays out the hub, the plate, the click and the three trains. The same room always gives the same layout. */
export function layoutTrain(room: TrainRoom): TrainLayout {
  const { W, H, corner } = room;
  const [cx0, cy0, cw, ch] = room.cover;
  const cs = Math.max(40, Math.min(cw, ch));
  const rad = Math.min(room.radius || 0, cs / 2);
  let hx = cx0 + cw / 2;
  let hy = cy0 + ch / 2;
  let bore = Math.SQRT2 * (cs / 2 - rad) + rad + 8;
  const mu = Math.round(clampTo(cs / 122, 1.9, 3.4) * 20) / 20;
  const ringW = clampTo(cs * 0.11, 20, 46);
  let N0 = Math.round((bore + ringW + 2.5 * mu) / mu);
  const cp = corner ? cornerPlan(room, mu, N0 * mu) : null;
  if (cp) {
    hx = cp.hx;
    hy = cp.hy;
    N0 = cp.N0;
    bore = 0;
  }
  const R0 = N0 * mu;
  const reach = Math.max(Math.hypot(hx, hy), Math.hypot(W - hx, hy), Math.hypot(hx, H - hy), Math.hypot(W - hx, H - hy));
  const Rc = R0 + 0.3 * Math.max(60, reach - R0);
  const shift = 4.6 * mu;
  const t = room.title;
  const plate = cp ? cp.plate : t && t[2] > 8 && t[3] > 8 ? grow(t, 30, 12) : null;
  // Centered, the words keep the arbors off; in the corner place the plate keeps the whole wheel off.
  const inPlate = (x: number, y: number, ra: number) =>
    plate !== null && (cp ? distToRect(x, y, plate) < ra + 6 : x > plate[0] && x < plate[0] + plate[2] && y > plate[1] && y < plate[1] + plate[3]);
  const others = cp ? cp.far : room.hush.filter((r) => r !== t);
  const keepOff = room.controls.filter((r) => r[3] < H * 0.45).concat(others);
  const pawl = placePawl(room, hx, hy, R0, mu, cp ? [cp.plate, ...keepOff] : null);

  const rand = seeded(SEED);
  const front = buildTrain({
    W,
    H,
    x: hx,
    y: hy,
    N: N0,
    mu,
    max: 150,
    rand,
    tries: cp && cp.far.length ? 40 : 0,
    counts: FRONT_COUNTS,
    reject: (x, y, ra) => inPlate(x, y, ra) || keepOff.some((r) => distToRect(x, y, r) < ra + 8) || Math.hypot(x - pawl.px, y - pawl.py) < ra + 18 * mu,
    clear: (x, y) => (Math.hypot(x - hx, y - hy) > Rc - 70 ? shift + 3 : 3),
  });
  front[0].metal = "brass";
  for (let i = 1; i < front.length; i++) {
    const g = front[i];
    const p = g.parent;
    if (p?.outer) {
      g.outer = true;
      g.root = p.root;
    } else if (Math.hypot(g.x - hx, g.y - hy) > Rc) {
      g.outer = true;
      g.clutchRoot = true;
      g.root = g;
      g.idle = ((rand() < 0.5 ? -1 : 1) * (0.5 + rand()) * 1.6) / g.N;
      g.vOwn = g.idle;
    }
    g.metal = g.N <= 12 ? "steel" : g.outer ? "bronze" : rand() < 0.14 ? "copper" : "brass";
  }
  const side = hx > W / 2 ? -1 : 1;
  const mid = buildTrain({ W, H, x: hx + side * W * 0.17, y: hy - H * 0.31, N: 16, mu: Math.round(mu * 0.85 * 20) / 20, max: 130, rand, counts: MID_COUNTS });
  for (const g of mid) g.metal = g.N <= 10 ? "steel" : g.N >= 20 ? "bronze" : "copper";
  const far = buildTrain({ W, H, x: hx + side * W * 0.3, y: hy + H * 0.2, N: 44, mu: Math.round(mu * 2.3 * 20) / 20, max: 26, rand, counts: FAR_COUNTS });
  for (const g of far) g.metal = "steel";

  return {
    corner,
    hx,
    hy,
    bore,
    mu,
    N0,
    R0,
    Rc,
    shift,
    plate,
    keepOff,
    pawl,
    front,
    mid,
    far,
    pinions: front.filter((g) => g.parent && g.N <= 20),
    midMu: mid[0].r / mid[0].N,
    farMu: far[0].r / far[0].N,
  };
}
