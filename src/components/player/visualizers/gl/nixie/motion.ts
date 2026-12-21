/*
 * Nixie's moving state: each tube's neon column eased toward its band, the glow round the neon on eased loudness, the
 * beat counter, and the roll a surge starts, which runs every digit through all ten numbers. The counter starts from
 * zero on each new track. Under Calm the beat and the surge read 0 and the bands are a fixed arch on loudness, so the
 * frames follow the loudness alone; paused, the columns sink to a low glow.
 */

// -- Local Imports --
import { band, clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { Frame } from "../kit";

// Tube positions a stage can hold.
const MAX_TUBES = 64;
// The column a paused tube sinks to.
const IDLE = 0.08;
// The seconds a surge spins the digits for.
const ROLL = 1.2;

export interface NixieMotion {
  col: Float32Array;
  glow: number;
  beats: number;
  roll: number;
  trackSeq: number;
  seeded: boolean;
}

export const createNixieMotion = (): NixieMotion => ({
  col: new Float32Array(MAX_TUBES),
  glow: 0.4,
  beats: 0,
  roll: 0,
  trackSeq: -1,
  seeded: false,
});

/** The column a tube is pulled to: tube `i` of `n` reads its share of the 24 bands. */
export function columnTarget(b: ArrayLike<number>, i: number, n: number, playing: boolean): number {
  if (!playing) return IDLE;
  return clamp(band(b, (i / Math.max(1, n - 1)) * 23) * 1.2, 0.03, 1);
}

/** Steps the motion by the frame's `dt`. A still has no history: the columns sit on their targets and nothing counts. */
export function stepNixie(m: NixieMotion, f: Pick<Frame, "sig" | "dt" | "playing" | "still" | "trackSeq">, b: ArrayLike<number>, n: number) {
  const { sig, dt } = f;
  if (m.trackSeq !== f.trackSeq) {
    m.trackSeq = f.trackSeq;
    m.beats = 0;
    m.roll = 0;
  }
  const count = Math.min(n, MAX_TUBES);
  if (f.still || !m.seeded) {
    for (let i = 0; i < count; i++) m.col[i] = columnTarget(b, i, n, f.playing);
    m.glow = sig.loudness;
    m.seeded = true;
    if (f.still) {
      m.beats = 0;
      m.roll = 0;
      return;
    }
  }
  m.glow += (sig.loudness - m.glow) * ease(dt, 0.5);
  if (sig.beat > 0) m.beats = (m.beats + 1) % 1000;
  if (sig.surge > 0) m.roll = ROLL;
  m.roll = Math.max(0, m.roll - dt);
  const k = ease(dt, 0.07);
  for (let i = 0; i < count; i++) m.col[i] += (columnTarget(b, i, n, f.playing) - m.col[i]) * k;
}

/** The digits to light: m:ss of the position (0:00 when nothing is loaded) and the beat count. A colon reads -1. */
export function nixieDigits(m: Pick<NixieMotion, "beats" | "roll">, position: number | null | undefined): { time: number[]; beats: number[] } {
  const secs = Math.max(0, Math.floor(position ?? 0));
  let time = [Math.floor(secs / 60) % 10, -1, Math.floor((secs % 60) / 10), secs % 10];
  let beats = [Math.floor(m.beats / 100), Math.floor(m.beats / 10) % 10, m.beats % 10];
  if (m.roll > 0) {
    const spin = (d: number, k: number) => (d < 0 ? d : Math.floor(m.roll * 30 + k * 3) % 10);
    time = time.map(spin);
    beats = beats.map((d, k) => spin(d, k + 4));
  }
  return { time, beats };
}
