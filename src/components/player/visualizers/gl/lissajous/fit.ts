/*
 * Where the Lissajous ribbon lies: the figure's centre and half extents in the room, and the weight each figure gets
 * so a simple one carries the same light as a dense one. Laid out once per layout.
 */

// -- Local Imports --
import { TAU, fitBox, grow } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";

/** The figures the ribbon follows from quiet to loud, as the two frequencies of x and y. */
export const FIGURES: readonly (readonly [number, number])[] = [[1, 2], [1, 3], [3, 2], [3, 4]];

export interface Placement {
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  // Per figure: the weight that keeps the light of the ribbon the same whichever figure it lies in.
  heft: number[];
}

// A simple figure is a shorter line than a dense one. Each is weighted by its length against the densest.
function figureHeft(ax: number, ay: number): number[] {
  const len = FIGURES.map(([a, b]) => {
    let sum = 0;
    let px = 0;
    let py = 0;
    for (let j = 0; j <= 400; j++) {
      const t = (j / 400) * TAU;
      const x = ax * Math.sin(a * t + 0.6);
      const y = ay * Math.sin(b * t);
      if (j) sum += Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    return sum;
  });
  return len.map((v) => Math.sqrt(len[len.length - 1] / v));
}

/**
 * Lays the figure round the cover as large as the room and the words allow. A block of words over the middle (the
 * lyric box) takes the figure round it as a frame instead.
 */
export function fitFigure(L: Room): Placement {
  let cx = L.cover.cx;
  let cy = L.cover.cy;
  const B = L.b;
  const over = L.hard.find((r) => cx > r[0] && cx < r[0] + r[2] && cy > r[1] && cy < r[1] + r[3]);
  if (!over) {
    const b = fitBox(L, cx, cy);
    return { cx, cy, ax: b.ax, ay: b.ay, heft: figureHeft(b.ax, b.ay) };
  }
  cx = over[0] + over[2] / 2;
  cy = over[1] + over[3] / 2;
  const ax = Math.min(cx - B.x0, B.x1 - cx) / 1.07 - 10;
  let ay = Math.min(cy - B.y0 - 30, B.y1 - cy - 8) / 1.07;
  for (const r of L.hard) {
    if (r === over) continue;
    const q = grow(r, 12);
    if (q[0] < cx + ax && q[0] + q[2] > cx - ax) ay = Math.min(ay, Math.max(cy - q[1] - q[3], q[1] - cy) / 1.07);
  }
  return { cx, cy, ax, ay, heft: figureHeft(ax, ay) };
}
