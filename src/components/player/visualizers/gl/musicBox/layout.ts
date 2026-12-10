/*
 * Where the Music Box lies: the disc's centre and radius, its label, the bridge's radius and length, the side the
 * comb's tines run out on, and the fly governor's spot on the bed. Pure, in CSS pixels with a top-left origin.
 *
 * Centered, the disc turns on the cover, which is its label, and runs well past the stage edges. The bridge takes
 * the radius with the longest run of open stage; the rays start at the label's rim, so the cover never stops them.
 * In the corner place the whole disc lies on the bed where its rim keeps the most room from the tile and its
 * words, the controls and the queue, drawn toward the anchor. A large text block away from the tile (the lyric box)
 * may lie over the disc's open face; the spindle and the bridge keep well off it. The governor stands only in
 * ambient, on open bed beside the disc.
 */

// -- Local Imports --
import { TAU, clampTo, distToRect, grow, rectGap } from "./shapes";

// -- Type Imports --
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** What the layout reads from the stage. */
export interface MusicRoom {
  W: number;
  H: number;
  // The rect the disc frames on: the cover, or the anchor in the corner place.
  cover: VisRect;
  radius: number;
  corner: boolean;
  ambient: boolean;
  tile: VisRect | null;
  // The title block, and every text block with a size.
  title: VisRect | null;
  hush: VisRect[];
  // The controls, one rect for the Player's row or one per group in ambient.
  controls: VisRect[];
  // The stage either side of the Player's hero: the queue beside it.
  strips: VisRect[];
  // The seek bar's top edge, or null.
  floor: number | null;
}

/** The fly governor's frame: its arbor, the unit vector out from the disc and the one across, and its scale. */
export interface Governor {
  gx: number;
  gy: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  // The arbor's distance from the disc's centre.
  D: number;
  k: number;
  // The vane length.
  Lv: number;
}

export interface MusicLayout {
  corner: boolean;
  cx: number;
  cy: number;
  // The label's radius; the punched tracks start just outside it.
  r0: number;
  // The bridge's angle and the length of track it covers.
  A: number;
  span: number;
  // The number of tracks and their pitch.
  N: number;
  pitch: number;
  R: number;
  // The side of the bridge the tines run out on.
  side: number;
  // The text blocks that may lie over the disc, where moving marks fade.
  far: VisRect[];
  gov: Governor | null;
  title: VisRect | null;
  // The working parts that get a calm rest under them.
  rests: VisRect[];
}

// A text block this close to the corner tile sits beside it.
const NEAR_TILE = 48;
// The share of the stage's short side the corner disc may take as its radius.
const CORNER_CAP = 0.52;
// The room the spindle keeps from a text block that may lie over the disc.
const SPINDLE_CLEAR = 124;
// A rest goes under a working part no taller than this share of the stage.
const REST_SHARE = 0.4;

const real = (r: VisRect) => r[2] > 1 && r[3] > 1;

/** The radius of track i, from the label outward. */
export const trackR = (L: MusicLayout, i: number) => L.r0 + 14 + (i + 0.5) * L.pitch;

/**
 * The title block: in the corner place the tallest text block beside the tile, so a lyric box mid-stage is never
 * taken for it; otherwise the hush rect nearest the cover rect's centre.
 */
export function musicTitle(rects: StageRects): VisRect | null {
  const tile = rects.tile;
  if (rects.place === "corner" && tile) {
    const beside = rects.hush.filter((r) => real(r) && rectGap(tile, r) < NEAR_TILE);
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
export function musicRoom(rects: StageRects, mask: VisRect | null, floor: number | null, ambient: boolean): MusicRoom {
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
  const strips: VisRect[] = [];
  if (mask) {
    // Above and below the hero the stage is open bed: the controls and the floor keep the disc off them there.
    const [mx, , mw] = mask;
    const sides: VisRect[] = [
      [0, 0, mx, H],
      [mx + mw, 0, W - mx - mw, H],
    ];
    for (const r of sides) if (real(r)) strips.push(r);
  }
  return {
    W,
    H,
    cover: rects.cover,
    radius: rects.radius,
    corner: rects.place === "corner",
    ambient,
    tile: rects.tile,
    title: musicTitle(rects),
    hush: rects.hush.filter(real),
    controls,
    strips,
    floor,
  };
}

interface CornerDisc {
  cx: number;
  cy: number;
  R: number;
  r0: number;
  block: VisRect[];
  far: VisRect[];
}

/** The corner place: the disc where its rim keeps the most room from the working parts, drawn toward the anchor. */
function cornerDisc(room: MusicRoom): CornerDisc {
  const { W, H } = room;
  const c = room.cover;
  const tile = room.tile ?? c;
  const near = room.hush.filter((r) => rectGap(tile, r) < NEAR_TILE);
  const far = room.hush.filter((r) => rectGap(tile, r) >= NEAR_TILE);
  const xs = [tile, ...near];
  const x0 = Math.min(...xs.map((r) => r[0]));
  const y0 = Math.min(...xs.map((r) => r[1]));
  const plate: VisRect = [x0, y0, Math.max(...xs.map((r) => r[0] + r[2])) - x0, Math.max(...xs.map((r) => r[1] + r[3])) - y0];
  const avoid = room.controls.concat(room.strips);
  const hard = [grow(plate, 22), ...avoid.map((r) => grow(r, 16))];
  if (room.floor != null) hard.push([0, room.floor - 10, W, H]);
  const ax = c[0] + c[2] / 2;
  const ay = c[1] + c[3] / 2;
  const Rmax = Math.min(W, H) * CORNER_CAP;
  const clear = (px: number, py: number) => {
    let d = Infinity;
    for (const q of hard) d = Math.min(d, distToRect(px, py, q));
    return d;
  };
  const roomAt = (px: number, py: number) => Math.min(Math.min(px, W - px, py, H - py) * 1.3 + 14, clear(px, py));
  // With a large block over the middle, the spindle and the bridge must sit clear of it: the disc then rises from
  // an edge, as far off the stage as it needs, and the block lies over its open face.
  const roomFar = (px: number, py: number) => (px < 24 || py < 24 || px > W - 24 || py > H - 24 ? -1 : clear(px, py));
  const spindleClear = (px: number, py: number) => far.every((q) => distToRect(px, py, q) > SPINDLE_CLEAR);
  let best: { px: number; py: number; rm: number; sc: number } | null = null;
  for (let i = 0; i <= 40; i++) {
    for (let j = 0; j <= 26; j++) {
      const px = (W * i) / 40;
      const py = (H * j) / 26;
      if (far.length && !spindleClear(px, py)) continue;
      const rm = far.length ? roomFar(px, py) : roomAt(px, py);
      const sc = Math.min(rm, Rmax) - 0.3 * Math.hypot(px - ax, py - ay);
      if (!best || sc > best.sc) best = { px, py, rm, sc };
    }
  }
  const spot = best ?? { px: ax, py: ay, rm: Rmax };
  const R = Math.max(120, Math.min(spot.rm, Rmax));
  return { cx: spot.px, cy: spot.py, R, r0: clampTo(R * 0.17, 26, 54), block: [plate, ...far, ...avoid], far };
}

/** Lays out the disc, the bridge and the governor. The same room always gives the same layout. */
export function layoutMusicBox(room: MusicRoom): MusicLayout {
  const { W, H } = room;
  const c = room.cover;
  const cd = room.corner ? cornerDisc(room) : null;
  const cx = cd ? cd.cx : c[0] + c[2] / 2;
  const cy = cd ? cd.cy : c[1] + c[3] / 2;
  const half = Math.max(c[2], c[3]) / 2;
  const rad = Math.min(room.radius || 0, half);
  const r0 = cd ? cd.r0 : Math.SQRT2 * (half - rad) + rad + 10;
  const others = room.hush.filter((r) => r !== room.title);
  const block = cd ? cd.block : [...(room.title ? [room.title] : []), ...others, ...room.controls, ...room.strips];

  // The run along a line offset sideways by o: how far it goes before it leaves the stage or meets a working part.
  const run = (a: number, o: number, pad: number) => {
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    let len = 0;
    for (let r = r0; r < r0 + 2000; r += 4) {
      if (cd && r > cd.R - 30) break;
      const px = cx + ux * r - uy * o;
      const py = cy + uy * r + ux * o;
      if (px < -pad || py < -pad || px > W + pad || py > H + pad) break;
      if (block.some((q) => distToRect(px, py, q) < 26)) break;
      len = r - r0;
    }
    return len;
  };
  // The bridge needs its own line clear, and the tines need one side clear: the tips may leave the stage a little.
  let best = { a: 0, len: 0, score: -Infinity, side: 1 };
  for (let i = 0; i < 48; i++) {
    const a = (i * TAU) / 48;
    const core = run(a, 0, 0);
    const sides = [1, -1].map((sg) => Math.min(run(a, sg * 70, 40), run(a, sg * 150, 90)));
    const side = sides[0] >= sides[1] ? -1 : 1;
    const len = Math.min(core, Math.max(sides[0], sides[1]) + 20);
    const score = Math.min(len, 420) + 12 * Math.cos(a - Math.PI * 1.08);
    if (score > best.score) best = { a, len, score, side };
  }
  const len = clampTo(best.len, cd ? 60 : 90, 400);
  const span = Math.max(60, len - 26);
  const N = clampTo(Math.floor(span / 12), 12, 26);
  const corners = [
    [0, 0],
    [W, 0],
    [0, H],
    [W, H],
  ]
    .map(([qx, qy]) => Math.hypot(qx - cx, qy - cy))
    .sort((p, q) => p - q);
  const R = cd ? cd.R : Math.max(r0 + span + 34, corners[1] * 0.92);
  const gov = room.ambient ? placeGovernor(W, H, cx, cy, R, block) : null;

  const title = room.title;
  const far = cd ? cd.far : [];
  const nearOthers = others.filter((r) => !far.includes(r));
  const rests = room.controls.concat(nearOthers).filter((r) => r[3] < H * REST_SHARE);
  return { corner: !!cd, cx, cy, r0, A: best.a, span, N, pitch: (span - 14) / N, R, side: best.side, far, gov, title, rests };
}

/**
 * The fly governor lies on the bed beside the disc, where the bed shows and nothing needs reading. Its footprint,
 * in its own frame (out from the disc, then across): the vane circle, the cock foot on one side, the worm and shaft
 * on the other. Null when no spot keeps it on stage and clear of every block.
 */
function placeGovernor(W: number, H: number, cx: number, cy: number, R: number, block: VisRect[]): Governor | null {
  const k = clampTo(Math.min(W, H) / 620, 0.9, 1.5);
  const Lv = 50 * k;
  const foot: [number, number][] = [
    [-Lv - 4 * k, -Lv - 32 * k],
    [Lv + 4 * k, -Lv - 32 * k],
    [-Lv - 4 * k, Lv + 6 * k],
    [Lv + 4 * k, Lv + 6 * k],
    [0, 0],
  ];
  let gov: Governor | null = null;
  let gBest = -1;
  for (let i = 0; i < 72; i++) {
    const a = (i * TAU) / 72;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    for (const d of [60, 85, 110]) {
      const gx = cx + ux * (R + d * k);
      const gy = cy + uy * (R + d * k);
      for (const sg of [1, -1]) {
        const nx = -uy * sg;
        const ny = ux * sg;
        const pts = foot.map(([p, q]) => [gx + ux * p + nx * q, gy + uy * p + ny * q]);
        if (pts.some(([px, py]) => px < 6 || py < 6 || px > W - 6 || py > H - 6)) continue;
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        const bb: VisRect = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
        let room = Infinity;
        for (const q of block) room = Math.min(room, Math.max(0, q[0] - (bb[0] + bb[2]), bb[0] - (q[0] + q[2]), q[1] - (bb[1] + bb[3]), bb[1] - (q[1] + q[3])));
        if (room < 20) continue;
        const score = Math.min(room, 120) - d * 0.5;
        if (score > gBest) {
          gBest = score;
          gov = { gx, gy, ux, uy, nx, ny, D: R + d * k, k, Lv };
        }
      }
    }
  }
  return gov;
}
