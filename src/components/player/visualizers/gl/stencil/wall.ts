/*
 * The brick wall and the prints' places on it. The joints are drawn once per picture, under and over the paint, so
 * paint sinks into them; the places are staggered rows of squares, tried a little to each side before one that would
 * touch the words or the controls is given up, and sorted outward from the cover.
 */

// -- Local Imports --
import { clamp, gap, rng, surface } from "../shared/paint";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { PaintRect, Scratch } from "../shared/paint";

export interface PrintCell {
  x: number;
  y: number;
  rot: number;
  d: number;
}

// Offsets tried in turn for a print that would touch the words or the controls.
const NUDGES: readonly (readonly [number, number])[] = [[0, 0], [0, -18], [0, 18], [-22, 0], [22, 0], [0, -36], [0, 36]];

/** The mortar joints and the faint brick tones, for `dark` or light ground. */
export function drawJoints(scratch: Scratch, st: MockStage, prev: OffscreenCanvas | null): OffscreenCanvas {
  const { w: W, h: H } = st;
  const dark = !st.light;
  const [j, jx] = surface(scratch, W, H, st.dpr, prev);
  const bw = 66;
  const bh = 25;
  const q = rng(4);
  for (let row = 0; row * bh < H + bh; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let col = -1; col * bw < W + bw; col++) {
      const x = col * bw + off + (q() - 0.5) * 2;
      const y = row * bh + (q() - 0.5) * 1.5;
      const t = q();
      jx.fillStyle = t > 0.5 ? `rgba(255, 255, 255, ${(t - 0.5) * 0.09})` : `rgba(0, 0, 0, ${(0.5 - t) * (dark ? 0.5 : 0.1)})`;
      jx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
    }
  }
  jx.strokeStyle = dark ? "rgba(0, 0, 0, 0.55)" : "rgba(40, 30, 30, 0.13)";
  jx.lineWidth = 2.2;
  for (let row = 0; row * bh < H + bh; row++) {
    jx.beginPath();
    jx.moveTo(0, row * bh);
    jx.lineTo(W, row * bh);
    for (let col = -1; col * bw < W + bw; col++) {
      const x = col * bw + (row % 2 ? bw / 2 : 0);
      jx.moveTo(x, row * bh);
      jx.lineTo(x, row * bh + bh);
    }
    jx.stroke();
  }
  return j;
}

/** The side of a print and the places for them, nearest the cover first. `r` is the picture's seeded stream. */
export function layoutPrints(st: MockStage, rects: readonly PaintRect[], r: () => number): { size: number; cells: PrintCell[] } {
  const { w: W, h: H } = st;
  const S = clamp(Math.round(Math.min(W, H) / (st.layout === "player" ? 5.6 : 4.7)), 110, 176);
  const pitch = S + 16;
  const tile = st.geo.tile;
  const tx = tile[0] + tile[2] / 2;
  const ty = tile[1] + tile[3] / 2;
  const cells: PrintCell[] = [];
  for (let row = -1; row * pitch < H; row++) {
    for (let col = -1; col * pitch < W + pitch; col++) {
      const x0 = col * pitch + (row % 2 ? pitch * 0.5 : 0) + (r() - 0.5) * 14 + 10;
      const y0 = row * pitch + (r() - 0.5) * 12 + 26;
      const fits = ([ox, oy]: readonly [number, number]) =>
        !rects.some((k) => k.kind !== "queue" && k.kind !== "tile" && x0 + ox < k.x + k.w + 4 && x0 + ox + S > k.x - 4 && y0 + oy < k.y + k.h + 4 && y0 + oy + S > k.y - 4);
      const nudge = NUDGES.find(fits);
      if (!nudge) continue;
      const x = x0 + nudge[0];
      const y = y0 + nudge[1];
      if (x + S < 30 || y + S < 30 || x > W - 30 || y > H - 30) continue;
      if (gap(rects, x + S / 2, y + S / 2, ["tile"]) < -S * 0.2) continue;
      cells.push({ x, y, rot: (r() - 0.5) * 0.07, d: Math.hypot(x + S / 2 - tx, y + S / 2 - ty) * (0.85 + r() * 0.3) });
    }
  }
  cells.sort((a, b) => a.d - b.d);
  return { size: S, cells };
}
