/*
 * Where Palette puts things: the twelve nuts on a ring round the cover (or inside a ring when the cover sits in the
 * corner) and the pools the knife mixes in. Where the words take the ring, the rest of the nuts go wherever there is
 * room, nearest the ring first.
 */

// -- Local Imports --
import { box, gap, rng, shade, toHsl } from "../shared/paint";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { PaintRect, Rgb } from "../shared/paint";

// The nuts of paint on the palette.
export const NUT_COUNT = 12;

/** A spot on the stage with its distance to what paint keeps off and to the focus, and how far it sits off the ring. */
export interface Spot {
  x: number;
  y: number;
  g: number;
  d: number;
  off: number;
}

export interface Layout {
  focus: [number, number];
  // Cover in the corner: the nuts ring the mixing, which goes on inside them.
  inward: boolean;
  nuts: Spot[];
  spots: Spot[];
}

const far = (p: Spot, list: readonly Spot[], min: number) => list.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= min);

const byAngle = (focus: readonly number[]) => (a: Spot, b: Spot) => Math.atan2(a.y - focus[1], a.x - focus[0]) - Math.atan2(b.y - focus[1], b.x - focus[0]);

export function layoutPalette(st: MockStage, rects: readonly PaintRect[]): Layout {
  const { w: W, h: H, geo } = st;
  const an = geo.place === "corner" ? geo.cover : geo.tile;
  const focus: [number, number] = [an[0] + an[2] / 2, an[1] + an[3] / 2];
  // Cover in the middle: the nuts hug its edge and the mixing goes on outside them.
  const inward = geo.place === "corner";
  let floor = geo.floor != null ? geo.floor : H;
  for (const k of rects) if (k.kind === "control") floor = Math.min(floor, k.y);
  if (inward) focus[1] = Math.min(focus[1], floor / 2 + 6);
  const ring = Math.min(W, floor) * 0.36;
  const q = rng(77);
  const cand: Spot[] = [];
  for (let i = 0; i < 2200; i++) {
    const x = 34 + q() * (W - 68);
    const y = 34 + q() * (H - 68);
    const g = gap(rects, x, y);
    if (g < 40) continue;
    const d = Math.hypot(x - focus[0], y - focus[1]);
    cand.push({ x, y, g, d, off: inward ? Math.abs(d - ring) : Math.abs(gap(rects, x, y, ["tile"]) - 46) });
  }
  const nuts: Spot[] = [];
  const ranked = cand.slice().sort((a, b) => a.off - b.off);
  for (const p of ranked) if (nuts.length < NUT_COUNT && p.off < 30 && far(p, nuts, 78)) nuts.push(p);
  for (const p of ranked) if (nuts.length < NUT_COUNT && far(p, nuts, 78)) nuts.push(p);
  nuts.sort(byAngle(focus));
  let spots: Spot[] = [];
  const room = (p: Spot) => (inward ? p.g > 54 && p.d < ring - 70 : p.off > 74 && p.off < 230 && gap(rects, p.x, p.y, ["tile", "text", "control"]) > 44);
  for (const p of cand) if (spots.length < 12 && room(p) && far(p, nuts, 66) && far(p, spots, 84)) spots.push(p);
  if (spots.length < 5) for (const p of cand) if (spots.length < 8 && p.g > 50 && far(p, nuts, 66) && far(p, spots, 84)) spots.push(p);
  if (!spots.length) spots = cand.filter((p) => far(p, nuts, 60)).slice(0, 4);
  spots.sort(byAngle(focus));
  return { focus, inward, nuts, spots };
}

/** The twelve colours of the nuts: the paint box and three shades of it, in hue order, closed by a white. */
export function squeezeNuts(palette: MockStage["palette"]): Rgb[] {
  const b = box(palette);
  const all = b.concat([shade(b[0], 0.45), shade(b[1], -0.35), shade(b[2], 0.4)]).sort((p, q) => toHsl(p)[0] - toHsl(q)[0]);
  return all.concat([[250, 246, 236] as Rgb]).slice(0, NUT_COUNT);
}
