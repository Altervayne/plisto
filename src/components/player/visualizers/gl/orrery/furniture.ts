/*
 * The geometry of the Orrery's furniture: the rects it follows and the castings built on them. Pure, in CSS pixels.
 *
 * Every block of words gets a plate, sized from the extent of its words, and the seek bar and the transport carry
 * the crank. Each held rect eases after its words: an edge moving outward fast, so new words are bare only briefly,
 * an edge closing in slower. A rect that goes (or a control group that fades) fades its furniture and is dropped.
 *
 * In ambient the first hush rect is the title block, and a later one standing apart from it is the lyric box, which
 * takes a plate only in the corner place, where karaoke shows it; elsewhere it is followed for the sun's rays but
 * carries no plate.
 */

// -- Local Imports --
import { TAU, easeBy, grow } from "./shapes";

// -- Type Imports --
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** A rect the furniture follows: where it is now, its presence 0..1, and whether it carries a word plate. */
export interface HeldRect {
  r: VisRect;
  a: number;
  plate: boolean;
}

export type Wanted = Map<string, { r: VisRect; plate: boolean }>;

// The follow's time constants: an edge moving outward, an edge closing in, and the presence.
export const OUT_TAU = 0.07;
export const IN_TAU = 0.22;
export const FADE_TAU = 0.2;
// Below this presence a rect no longer wanted is dropped.
export const DROP_AT = 0.02;

// The gap from the title block past which a later block of words in ambient is the lyric box.
export const LYRIC_GAP = 24;

/** Whether ambient hush rect `i` is the lyric box: a later block standing apart from the title block. */
export function isLyricBox(hush: VisRect[], i: number) {
  if (i === 0) return false;
  const t = hush[0];
  const r = hush[i];
  return Math.max(r[0] - t[0] - t[2], t[0] - r[0] - r[2], r[1] - t[1] - t[3], t[1] - r[1] - r[3]) >= LYRIC_GAP;
}

/** The rects the furniture wants this frame, keyed so a rect keeps its key while it moves. */
export function wantedRects(rects: StageRects, ambient: boolean): Wanted {
  const want: Wanted = new Map();
  rects.hush.forEach((r, i) => {
    const plate = !ambient || rects.place === "corner" || !isLyricBox(rects.hush, i);
    want.set(`hush${i}`, { r, plate });
  });
  for (const c of rects.controls) {
    if (c.shown && (c.role === "seek" || c.role === "transport")) want.set(c.role, { r: c.rect, plate: false });
  }
  if (rects.tile && rects.place === "corner") want.set("tile", { r: rects.tile, plate: false });
  return want;
}

/**
 * Eases every held rect toward its wanted one over `dt`. With `snap` (a still, or the first frame) every wanted
 * rect is taken as it is at full presence and the rest are dropped.
 */
export function followRects(held: Map<string, HeldRect>, want: Wanted, dt: number, snap: boolean) {
  if (snap) {
    held.clear();
    for (const [id, w] of want) held.set(id, { r: [...w.r], a: 1, plate: w.plate });
    return;
  }
  const out = easeBy(dt, OUT_TAU);
  const back = easeBy(dt, IN_TAU);
  const ka = easeBy(dt, FADE_TAU);
  for (const [id, { r: w, plate }] of want) {
    let h = held.get(id);
    if (!h) {
      h = { r: [...w], a: 0, plate };
      held.set(id, h);
    }
    h.plate = plate;
    const x0 = h.r[0] + (w[0] - h.r[0]) * (w[0] < h.r[0] ? out : back);
    const y0 = h.r[1] + (w[1] - h.r[1]) * (w[1] < h.r[1] ? out : back);
    const hx = h.r[0] + h.r[2];
    const hy = h.r[1] + h.r[3];
    const wx = w[0] + w[2];
    const wy = w[1] + w[3];
    const x1 = hx + (wx - hx) * (wx > hx ? out : back);
    const y1 = hy + (wy - hy) * (wy > hy ? out : back);
    h.r = [x0, y0, x1 - x0, y1 - y0];
    h.a += (1 - h.a) * ka;
  }
  for (const [id, h] of held) {
    if (want.has(id)) continue;
    h.a -= h.a * ka;
    if (h.a < DROP_AT) held.delete(id);
  }
}

// -- Castings --

/** One part of a casting: a rounded bar or a round boss. */
export type Part = { bar: true; x: number; y: number; w: number; h: number; r: number } | { bar: false; x: number; y: number; r: number };

/** A casting: its parts, filled as one shape; the box its gradients span; its presence; its screws (x, y, slot). */
export interface Casting {
  parts: Part[];
  box: VisRect;
  alpha: number;
  screws: [number, number, number][];
}

const bar = (x: number, y: number, w: number, h: number, r: number): Part => ({ bar: true, x, y, w, h, r });
const boss = (x: number, y: number, r: number): Part => ({ bar: false, x, y, r });

/** A word plate's rect: the words grown by its margins at scale `s`. */
export const plateRect = (r: VisRect, s: number) => grow(r, 15 * s + 3, 8 * s + 1);

/** Adds one part's outline, pulled in by `d`, to the current path of `c`. */
export function tracePart(c: OffscreenCanvasRenderingContext2D, p: Part, d: number) {
  if (p.bar) {
    const ww = p.w - 2 * d;
    const hh = p.h - 2 * d;
    if (ww > 0 && hh > 0) c.roundRect(p.x + d, p.y + d, ww, hh, Math.max(0, Math.min(p.r - d, ww / 2, hh / 2)));
  } else if (p.r - d > 0) {
    c.moveTo(p.x + p.r - d, p.y);
    c.arc(p.x, p.y, p.r - d, 0, TAU);
  }
}

/** Whether a plate beside the corner tile runs in under the tile's frame. */
export function joinsTile(plate: VisRect, tile: VisRect) {
  return (
    plate[0] > tile[0] + tile[2] / 2 &&
    plate[0] - (tile[0] + tile[2]) < 40 &&
    plate[1] < tile[1] + tile[3] &&
    plate[1] + plate[3] > tile[1]
  );
}

/**
 * The castings behind the words, at scale `s`: first the tile's frame with every plate that joins it, as one piece,
 * then each loose plate with an ear and a screw each side. Plates stacked beside the tile under 8 px apart merge.
 */
export function wordCastings(held: Map<string, HeldRect>, s: number): Casting[] {
  const tile = held.get("tile");
  const ear = 6.5 * s;
  const loose: Casting[] = [];
  const stack: VisRect[] = [];
  let alpha = 0;
  for (const [id, h] of held) {
    if (!id.startsWith("hush") || !h.plate) continue;
    const r = plateRect(h.r, s);
    if (tile && joinsTile(r, tile.r)) {
      stack.push(r);
      alpha = Math.max(alpha, h.a);
      continue;
    }
    const ym = r[1] + r[3] / 2;
    const xl = r[0] - ear * 0.35;
    const xr = r[0] + r[2] + ear * 0.35;
    loose.push({
      parts: [bar(r[0], r[1], r[2], r[3], 9 * s), boss(xl, ym, ear), boss(xr, ym, ear)],
      box: [r[0] - ear, r[1], r[2] + 2 * ear, r[3]],
      alpha: h.a,
      screws: [
        [xl, ym, xl * 0.31],
        [xr, ym, xr * 0.31 + 1],
      ],
    });
  }
  if (!tile) return loose;
  const parts: Part[] = [];
  const screws: [number, number, number][] = [];
  const t = grow(tile.r, 7 * s);
  let box: VisRect = [...t];
  const add = (r: VisRect) => {
    const x0 = Math.min(box[0], r[0]);
    const y0 = Math.min(box[1], r[1]);
    box = [x0, y0, Math.max(box[0] + box[2], r[0] + r[2]) - x0, Math.max(box[1] + box[3], r[1] + r[3]) - y0];
  };
  stack.sort((p, q) => p[1] - q[1]);
  const x0 = tile.r[0] + tile.r[2] - 4;
  stack.forEach((r, i) => {
    const next = stack[i + 1];
    const ym = r[1] + r[3] / 2;
    const h = next && next[1] - (r[1] + r[3]) < 8 ? next[1] + 20 * s + 4 - r[1] : r[3];
    parts.push(bar(x0, r[1], r[0] + r[2] - x0, h, 9 * s), boss(r[0] + r[2] + ear * 0.35, ym, ear));
    screws.push([r[0] + r[2] + ear * 0.35, ym, (r[0] + r[2] + ear * 0.35) * 0.31]);
    add([x0, r[1], r[0] + r[2] - x0 + ear * 1.4, r[3]]);
  });
  parts.push(bar(t[0], t[1], t[2], t[3], 12 + 7 * s));
  alpha = Math.max(alpha, tile.a);
  return [{ parts, box, alpha, screws }, ...loose];
}

/** The crank's furniture: the casting, and where the ratchet well and the rule's divisions go. */
export interface Crank {
  casting: Casting;
  // The play button's centre, the ratchet's hub, tooth tip and well radii.
  px: number;
  py: number;
  hub: number;
  tip: number;
  well: number;
  round: number;
  // The seek rect the divisions are engraved under.
  seek: VisRect;
}

/**
 * The crank at scale `s`: an engraved rule under the seek bar, and hung from it the boss that carries the transport,
 * with a neck where the boss hangs clear of the rule. Null without both the seek bar and the transport.
 */
export function crankOf(held: Map<string, HeldRect>, s: number): Crank | null {
  const seek = held.get("seek");
  const tr = held.get("transport");
  if (!seek || !tr) return null;
  const rule = grow(seek.r, 13 * s + 2, 7 * s + 1);
  const body = grow(tr.r, 11 * s + 2, 6 * s + 1);
  const px = tr.r[0] + tr.r[2] / 2;
  const py = tr.r[1] + tr.r[3] / 2;
  const hub = Math.max(tr.r[3] / 2, 16);
  const tip = hub + 8 * s;
  const well = tip + 2 * s;
  const round = well + 4.5 * s;
  const ear = 6.5 * s;
  const ym = rule[1] + rule[3] / 2;
  const xl = rule[0] - ear * 0.35;
  const xr = rule[0] + rule[2] + ear * 0.35;
  const parts: Part[] = [
    bar(rule[0], rule[1], rule[2], rule[3], 8 * s),
    boss(xl, ym, ear),
    boss(xr, ym, ear),
    bar(body[0], body[1], body[2], body[3], body[3] / 2),
    boss(px, py, round),
  ];
  if (py - round > rule[1] + rule[3] - 3) parts.push(bar(px - 15 * s, rule[1] + rule[3] - 6, 30 * s, py - round - rule[1] - rule[3] + 12, 2));
  const top = rule[1];
  const bot = Math.max(body[1] + body[3], py + round);
  return {
    casting: {
      parts,
      box: [rule[0] - ear, top, rule[2] + 2 * ear, bot - top],
      alpha: Math.min(seek.a, tr.a),
      screws: [
        [xl, ym, 0.6],
        [xr, ym, 2.2],
      ],
    },
    px,
    py,
    hub,
    tip,
    well,
    round,
    seek: seek.r,
  };
}
