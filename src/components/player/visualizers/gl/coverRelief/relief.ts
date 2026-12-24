/*
 * How Cover Relief's land stands: how far it may rise, and where a column's crown is. The drawing itself is on the
 * GPU (reliefGl.ts).
 */

// -- Type Imports --
import type { Cast } from "./cast";

export interface ReliefLook {
  // How far above the cast's top row the relief may rise, in backing pixels.
  up: number;
  // How strongly a slope takes or loses the light.
  kLit: number;
  // The depth over which a tall face darkens toward its foot, in backing pixels.
  foot: number;
  // Every `step`-th row carries a contour line, of colour `line` at strength `lineA`; 0 draws none.
  step: number;
  line: readonly [number, number, number];
  lineA: number;
  // The tile corner radius in backing pixels; the art inside the tile is cut to it.
  rad: number;
}

/**
 * How far the relief may stand, 0..1: it eases in while playing and out when paused, and a still lies flat, so the
 * resting tile is the cover exactly.
 */
export function stepStand(stand: number, playing: boolean, still: boolean, dt: number): number {
  if (still) return 0;
  return stand + ((playing ? 1 : 0) - stand) * (1 - Math.exp(-dt / 0.35));
}

/** The highest buffer row any ridge reaches in column x; the buffer is n + up tall, its top row 0. */
export function crownOf(cs: Cast, amp: Float32Array, up: number, x: number): number {
  const { n, hgt } = cs;
  let top = n + up;
  for (let j = 0; j < n; j++) top = Math.min(top, Math.max(0, Math.round(up + j - hgt[j * n + x] * amp[j])));
  return top;
}
