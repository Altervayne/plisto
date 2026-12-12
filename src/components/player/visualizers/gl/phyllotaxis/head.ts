/*
 * Where Phyllotaxis puts its seed head: the centre and the rim it grows to, how many seeds fill it, and where a seed
 * shrinks to nothing. With the cover centered the head sits behind the tile; with a lyric box mid-stage it sits behind
 * the box; otherwise it is the largest circle in the room that stays off the tile and the words.
 */

// -- Local Imports --
import { clamp, grow } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The gap a seed is sized against, in CSS pixels. */
export const SPACING = 11.5;

export interface Head {
  L: Room;
  // The centre, the radius of the hidden core the seeds come out from, and the rim the head may reach.
  hx: number;
  hy: number;
  r0: number;
  Rmax: number;
  // The radius the oldest seed sits at when the head is at rest, and the seeds that fill the head to it.
  Rb: number;
  total: number;
  // The rects behind which a seed shrinks to nothing: the words and the corner tile.
  quiet: VisRect[];
  // The cover's face in the centered place, where no seed is drawn.
  cut: [number, number, number, number] | null;
}

export function layHead(L: Room): Head {
  const c = L.cover;
  const B = L.b;
  // A block of words that takes the middle of the room, as the lyric box does.
  const box = L.center ? undefined : L.hush.find((q) => q[2] * q[3] > 0.2 * (B.x1 - B.x0) * (B.y1 - B.y0));
  let hx: number;
  let hy: number;
  let r0 = 0;
  if (L.center) {
    hx = c.cx;
    hy = c.cy;
    r0 = c.w * 0.44;
  } else if (box) {
    hx = box[0] + box[2] / 2;
    hy = box[1] + box[3] / 2;
    r0 = box[3] * 0.45;
  } else {
    hx = (B.x0 + B.x1) / 2;
    hy = (B.y0 + B.y1) / 2 + 8;
  }
  let Rmax = Math.min(hx - B.x0, B.x1 - hx, hy - B.y0) - 10;
  // Round the lyric box the head is wider than the room is tall: the seeds come out from behind the box as they do
  // from behind a centered cover, and the stage crops the head above and below.
  if (box) Rmax = Math.min(hx - B.x0, B.x1 - hx) - 10;
  else if (!L.center) {
    // The whole head shows: the largest circle in the room that stays off the tile and the words.
    const fit = (y: number) =>
      Math.min(
        hx - B.x0 - 10,
        B.x1 - hx - 10,
        y - B.y0 - 10,
        B.y1 - y - 6,
        ...L.hard.map((q) => Math.hypot(Math.max(q[0] - hx, 0, hx - q[0] - q[2]), Math.max(q[1] - y, 0, y - q[1] - q[3])) - 14),
      );
    let best = hy;
    for (let y = hy; y < B.y1 - 60; y += 6) if (fit(y) > fit(best) + 0.5) best = y;
    hy = best;
    Rmax = fit(hy);
  }
  // A room too small for a head still gets a rim past its core.
  Rmax = Math.max(Rmax, r0 + 24);
  const Rb = r0 + (Rmax - r0) * 0.72;
  const total = Math.max(8, Math.round((Math.PI * (Rb * Rb - r0 * r0)) / (SPACING * SPACING * 0.82)));
  const quiet = L.hush.map((q) => grow(q, 8, 5));
  if (!L.center) quiet.push(grow(L.tile, 6));
  const cut: Head["cut"] = L.center ? [c.x + 3, c.y + 3, c.x + c.w - 3, c.y + c.h - 3] : null;
  return { L, hx, hy, r0, Rmax, Rb, total, quiet, cut };
}

/** How much of a seed at (x, y) shows: 0 behind the words, the tile and the seek bar, 1 clear of them. */
export function showAt(H: Head, x: number, y: number): number {
  const L = H.L;
  let k = 1;
  for (const q of H.quiet) {
    const dx = Math.max(q[0] - x, 0, x - q[0] - q[2]);
    const dy = Math.max(q[1] - y, 0, y - q[1] - q[3]);
    k = Math.min(k, clamp(Math.hypot(dx, dy) / 24, 0, 1));
  }
  k = Math.min(k, clamp((L.b.y1 - y) / 26, 0, 1));
  if (L.masked) k = Math.min(k, clamp((x - L.b.x0 - 4) / 22, 0, 1), clamp((L.b.x1 - 8 - x) / 22, 0, 1), clamp((y - 6) / 20, 0, 1));
  return k * k * (3 - 2 * k);
}
