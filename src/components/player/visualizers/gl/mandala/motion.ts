/*
 * How the Mandala moves with the song. Each ring eases toward the mean of its three bands; loudness sets how many
 * rings are laid; a beat clicks every other ring round by half a fold, the two halves taking turns, and the beat
 * envelope reaches the petals out. None of it is light: brightness is the level's alone.
 */

// -- Local Imports --
import { RINGS } from "./figure";
import { clamp, ease } from "../shared/lines";
import { beatFollow, followBeat } from "../shared/rings";

// -- Type Imports --
import type { BeatFollow } from "../shared/rings";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type MandalaSignal = Pick<VisualSignal, "bands" | "beat" | "beatWeight" | "level" | "loudness">;

export interface MandalaMotion {
  bt: BeatFollow;
  env: number;
  // Each ring's turn, and the turn it eases to.
  rot: number[];
  to: number[];
  // Each ring's eased band level.
  lv: number[];
  // How many rings are laid, fractional: ring i shows by clamp(open - i, 0, 1).
  open: number;
  flip: number;
  drift: number;
  seeded: boolean;
}

export function createMandalaMotion(): MandalaMotion {
  return { bt: beatFollow(), env: 0, rot: RINGS.map(() => 0), to: RINGS.map(() => 0), lv: RINGS.map(() => 0.2), open: 4, flip: 0, drift: 0, seeded: false };
}

/** The ring count loudness asks for: three at silence, all eight near full loudness. */
export const openFor = (loudness: number) => 3 + 5.6 * loudness;

/** How much of ring `i` is laid, 0..1. */
export const ringShown = (m: MandalaMotion, i: number) => clamp(m.open - i, 0, 1);

const ringBand = (s: MandalaSignal, i: number) => (s.bands[i * 3] + s.bands[i * 3 + 1] + s.bands[i * 3 + 2]) / 3;

/** Steps the motion by `dt`. The first step lands on the signal, so a still shows the song as it stands. */
export function stepMandala(m: MandalaMotion, s: MandalaSignal, dt: number) {
  if (!m.seeded) {
    m.seeded = true;
    m.open = openFor(s.loudness);
    RINGS.forEach((_, i) => (m.lv[i] = ringBand(s, i)));
  }
  m.env = followBeat(m.bt, s, dt);
  if (s.beat > 0) {
    m.flip ^= 1;
    RINGS.forEach((r, i) => {
      if (i % 2 === m.flip) m.to[i] += ((i % 4 < 2 ? 1 : -1) * Math.PI) / r[1];
    });
  }
  m.drift += dt * 0.03 * (0.3 + s.level);
  m.open += (openFor(s.loudness) - m.open) * ease(dt, 0.8);
  RINGS.forEach((_, i) => {
    m.rot[i] += (m.to[i] - m.rot[i]) * ease(dt, 0.07);
    m.lv[i] += (ringBand(s, i) - m.lv[i]) * ease(dt, 0.08);
  });
}
