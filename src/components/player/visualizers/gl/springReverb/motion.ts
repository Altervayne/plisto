/*
 * Spring's motion state. Each beat sends a wave packet from the drive end and sets every spring ringing in its
 * standing mode; a surge shakes the tank and rings every spring hard; the mids make the coils hum; the loudness
 * lights the glint and the drive coil. Every beat, surge and band term is gated on a nonzero drive and on playing,
 * so under Calm the frames follow the loudness alone and a pause starts nothing.
 */

// -- Local Imports --
import { ease } from "../shared/lines";

// -- Type Imports --
import type { Frame } from "../kit";

/** Beats whose packets are still running down the springs. */
const WAVES = 8;
/** The springs that keep their own ring. */
export const SPRINGS = 4;

export interface SpringWave {
  t: number;
  a: number;
}

export interface SpringMotion {
  waves: SpringWave[];
  // The tank's shake after a surge, 1 down to 0.
  crash: number;
  light: number;
  // Each spring's ring strength and the phase of its vibration.
  ring: Float32Array;
  ringT: Float32Array;
  // The coils' hum, from the mids.
  hum: number;
  trackSeq: number;
  seeded: boolean;
}

export const createSpringMotion = (): SpringMotion => ({
  waves: [],
  crash: 0,
  light: 0.4,
  ring: new Float32Array(SPRINGS),
  ringT: new Float32Array(SPRINGS),
  hum: 0,
  trackSeq: -1,
  seeded: false,
});

/** Steps the motion by the frame's `dt`. A new track starts from rest; a still or the first frame lands on the signal. */
export function stepSpring(m: SpringMotion, f: Pick<Frame, "sig" | "dt" | "t" | "playing" | "still" | "trackSeq">) {
  const { sig, dt } = f;
  const live = sig.drive > 0 && f.playing;
  if (m.trackSeq !== f.trackSeq) {
    m.trackSeq = f.trackSeq;
    m.waves.length = 0;
    m.crash = 0;
    m.ring.fill(0);
  }
  if (live && sig.beat > 0) {
    const a = Math.min(1.4, 0.4 + 0.6 * sig.beat);
    m.waves.push({ t: f.t, a });
    if (m.waves.length > WAVES) m.waves.shift();
    for (let i = 0; i < SPRINGS; i++) m.ring[i] = Math.min(1.2, m.ring[i] + a * (0.5 - i * 0.08));
  }
  if (live && sig.surge > 0) {
    m.crash = 1;
    m.ring.fill(1.2);
  }
  m.crash = Math.max(0, m.crash - dt * 0.9);
  for (let i = 0; i < SPRINGS; i++) {
    m.ring[i] *= Math.exp(-dt / 1.4);
    m.ringT[i] += dt * (38 + i * 9);
  }
  m.hum = live ? sig.mid * 1.1 : 0;
  if (f.still || !m.seeded) {
    m.light = sig.loudness;
    m.seeded = true;
  } else m.light += (sig.loudness - m.light) * ease(dt, 0.6);
}
