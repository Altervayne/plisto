/*
 * Spill's motion state. Each beat sends a ripple down the ribbon and turns the pencil one face in its hub, which rocks
 * it in the hole; the highs travel the twist; the swell opens the loops; the loudness lights the glossy side. Every
 * beat, band and swell term is gated on a nonzero drive and on playing, so under Calm the frames follow the loudness
 * alone and a pause holds still.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { Frame } from "../kit";

/** Beats whose ripples are still running down the ribbon. */
const RIPPLES = 6;
// The loops' opening at rest and under Calm.
const SWELL_REST = 0.2;

export interface Ripple {
  t: number;
  a: number;
}

export interface SpillMotion {
  ripples: Ripple[];
  // The twist's travel along the ribbon, in half turns.
  twist: number;
  // The pencil's turn in its hub and the turn it eases toward, in radians.
  wind: number;
  windTo: number;
  // The pencil's rock in the hole and its speed.
  rock: number;
  rockV: number;
  light: number;
  swell: number;
  trackSeq: number;
  seeded: boolean;
}

export const createSpillMotion = (): SpillMotion => ({
  ripples: [],
  twist: 0,
  wind: 0,
  windTo: 0,
  rock: 0,
  rockV: 0,
  light: 0.4,
  swell: SWELL_REST,
  trackSeq: -1,
  seeded: false,
});

/** Steps the motion by the frame's `dt`. A new track starts from rest; a still or the first frame lands on the signal. */
export function stepSpill(m: SpillMotion, f: Pick<Frame, "sig" | "dt" | "t" | "playing" | "still" | "trackSeq">) {
  const { sig, dt } = f;
  const live = sig.drive > 0 && f.playing;
  if (m.trackSeq !== f.trackSeq) {
    m.trackSeq = f.trackSeq;
    m.ripples.length = 0;
    m.twist = 0;
    m.wind = 0;
    m.windTo = 0;
    m.rock = 0;
    m.rockV = 0;
  }
  if (live && sig.beat > 0) {
    const a = Math.min(1.4, 0.4 + 0.6 * sig.beat);
    m.ripples.push({ t: f.t, a });
    if (m.ripples.length > RIPPLES) m.ripples.shift();
    m.windTo += (Math.PI / 3) * Math.min(1, a);
    m.rockV += 6 * a;
  }
  const swell = live ? sig.swell : SWELL_REST;
  if (f.still || !m.seeded) {
    m.light = sig.loudness;
    m.swell = swell;
    m.seeded = true;
  } else {
    m.light += (sig.loudness - m.light) * ease(dt, 0.6);
    m.swell += (swell - m.swell) * ease(dt, 0.4);
  }
  if (live) m.twist += dt * sig.high * 1.6;
  m.wind += (m.windTo - m.wind) * ease(dt, 0.07);
  // The pencil sits loose in the hub, so a turn rocks it and it settles.
  m.rockV += (-160 * m.rock - 9 * m.rockV) * dt;
  m.rock = clamp(m.rock + m.rockV * dt, -1.2, 1.2);
}
