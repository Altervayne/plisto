/*
 * The VU meter's moving parts: two needles on VU ballistics (a damped spring with a small overshoot), the bezel
 * lamps' warmth on eased loudness, and the peak lamp lit by hits. The left needle reads the low half of the bands,
 * the right the high half. Under Calm both needles ride the loudness and the peak lamp stays dark, so nothing
 * moves from the bands. Paused, the needles fall back to rest.
 */

// -- Local Imports --
import { band, clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type VuSignal = Pick<VisualSignal, "drive" | "loudness" | "bassHit" | "midHit">;

export interface VuMotion {
  // Needle positions 0..1 on the scale, and their speeds.
  n: [number, number];
  v: [number, number];
  peak: number;
  // The lamps' warmth.
  glow: number;
}

export const createVuMotion = (): VuMotion => ({ n: [0, 0], v: [0, 0], peak: 0, glow: 0.3 });

/** Where each needle is pulled to. */
export function needleTargets(sig: VuSignal, b: ArrayLike<number>): [number, number] {
  if (sig.drive <= 0) return [sig.loudness * 0.85, sig.loudness * 0.78];
  const lo = (band(b, 1) + band(b, 3) + band(b, 7) + band(b, 11)) / 4;
  const hi = (band(b, 12) + band(b, 16) + band(b, 19) + band(b, 22)) / 4;
  return [clamp(lo * 1.15, 0, 1.08), clamp(hi * 1.7, 0, 1.08)];
}

/** One frame of the meter. A still has no history: the needles sit on their targets and the lamps on the loudness. */
export function stepVu(m: VuMotion, sig: VuSignal, b: ArrayLike<number>, dt: number, playing: boolean, still: boolean) {
  const want = needleTargets(sig, b);
  if (still) {
    for (let k = 0; k < 2; k++) {
      m.n[k] = playing ? want[k] : 0;
      m.v[k] = 0;
    }
    m.peak = 0;
    m.glow = sig.loudness;
    return;
  }
  m.glow += (sig.loudness - m.glow) * ease(dt, 0.6);
  for (let k = 0; k < 2; k++) {
    const target = playing ? want[k] : 0;
    m.v[k] += ((target - m.n[k]) * 110 - m.v[k] * 17) * dt;
    m.n[k] = clamp(m.n[k] + m.v[k] * dt, -0.02, 1.1);
  }
  m.peak = Math.max(m.peak - dt * 4, sig.drive > 0 ? Math.max(sig.bassHit, sig.midHit) * 0.9 : 0);
}
