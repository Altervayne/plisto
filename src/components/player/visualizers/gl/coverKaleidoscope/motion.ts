/*
 * How Cover Kaleidoscope moves with the song. Loudness sets how far the mirrors swing in over the cover and how many
 * rings are laid; a loud beat pushes the fold a little further and it eases back, while a beat in a quiet passage
 * leaves the cover whole. A beat also clicks every other ring round by half a fold, the two halves taking turns.
 * None of it is light: brightness is the level's alone.
 */

// -- Local Imports --
import { HALF } from "./window";
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type KaleidoSignal = Pick<VisualSignal, "bands" | "beat" | "drive" | "level" | "loudness">;

/** Ring thickness in tile widths; ring i reads bands 5i..5i+4. */
export const RINGS = [0.36, 0.34, 0.4, 0.46];

export interface KaleidoMotion {
  // How far the mirrors have swung in, 0 the cover and 1 the full rosette.
  fold: number;
  // The fold loudness alone asks for, eased the same way: fold minus base is the beat's share.
  base: number;
  // The beat's push on the fold, decaying.
  fpk: number;
  // Each ring's turn, and the turn it eases to.
  rot: number[];
  to: number[];
  // Each ring's eased band level.
  lv: number[];
  // How many rings are laid, fractional: ring i shows by clamp(open - i, 0, 1).
  open: number;
  flip: number;
  // The window's wander phase, and the turn of the view through the mirrors, rad.
  drift: number;
  spin: number;
  // The beat's push on the turn, decaying.
  kick: number;
  seeded: boolean;
}

export function createKaleidoMotion(): KaleidoMotion {
  return { fold: 0, base: 0, fpk: 0, rot: RINGS.map(() => 0), to: RINGS.map(() => 0), lv: RINGS.map(() => 0.2), open: 1.5, flip: 0, drift: 0, spin: 0, kick: 0, seeded: false };
}

/** The ring count loudness asks for. */
export const openFor = (loudness: number) => 0.6 + 3.8 * clamp((loudness - 0.3) / 0.6, 0, 1);

/** The fold loudness alone asks for; under Calm the mirrors swing in less far. */
const foldFor = (s: KaleidoSignal) => clamp((s.loudness - 0.4) / 0.3, 0, 1) * (s.drive > 0 ? 1 : 0.7);

function ringBand(s: KaleidoSignal, i: number): number {
  let b = 0;
  for (let k = 0; k < 5; k++) b += s.bands[Math.min(23, i * 5 + k)] / 5;
  return b;
}

/** Steps the motion by `dt`. The first step lands on the signal, so a still shows the song as it stands. */
export function stepKaleido(m: KaleidoMotion, s: KaleidoSignal, dt: number) {
  if (!m.seeded) {
    m.seeded = true;
    m.open = openFor(s.loudness);
    m.fold = foldFor(s);
    m.base = m.fold;
    RINGS.forEach((_, i) => (m.lv[i] = ringBand(s, i)));
  }
  if (s.beat > 0) {
    m.flip ^= 1;
    RINGS.forEach((_, i) => {
      if (i % 2 === m.flip) m.to[i] += (i % 4 < 2 ? 1 : -1) * HALF;
    });
  }
  // The art keeps turning through the mirrors whenever the music plays: slowly on the level, with a kick on a beat.
  if (s.beat > 0) m.kick = Math.max(m.kick, Math.min(1.4, 0.5 + 0.5 * s.beat));
  m.kick *= Math.exp(-dt / 0.45);
  m.drift += dt * (0.2 + 0.5 * s.level);
  m.spin += dt * (0.12 + 0.4 * s.level + 1.3 * m.kick);
  const push = s.beat > 0 ? 0.25 * Math.min(1.4, 0.4 + 0.6 * s.beat) * clamp((s.loudness - 0.46) / 0.24, 0, 1) : 0;
  m.fpk = Math.max(m.fpk * Math.exp(-dt / 0.35), push);
  const foldTo = foldFor(s) + m.fpk;
  m.fold += (clamp(foldTo, 0, 1) - m.fold) * ease(dt, foldTo > m.fold ? 0.05 : 0.6);
  const baseTo = foldFor(s);
  m.base += (clamp(baseTo, 0, 1) - m.base) * ease(dt, baseTo > m.base ? 0.05 : 0.6);
  m.open += (openFor(s.loudness) - m.open) * ease(dt, 0.8);
  RINGS.forEach((_, i) => {
    m.rot[i] += (m.to[i] - m.rot[i]) * ease(dt, 0.07);
    m.lv[i] += (ringBand(s, i) - m.lv[i]) * ease(dt, 0.1);
  });
}

// The most the beat's share may dim the tile.
const SHADE_MAX = 0.5;

/** The tile's mean luma at a fold, read between the entries of `lum`, measured at evenly spaced folds from 0 to 1. */
export function lumaAt(lum: readonly number[], fold: number): number {
  const x = clamp(fold, 0, 1) * (lum.length - 1);
  const i = Math.min(lum.length - 2, Math.floor(x));
  return lum[i] + (lum[i + 1] - lum[i]) * (x - i);
}

/**
 * How much to dim the tile so the beat's share of the fold adds no light, from the tile's mean luma by fold (`lum`,
 * the cover first and the full rosette last). 0 when the fold is the loudness fold alone.
 */
export function beatShade(m: Pick<KaleidoMotion, "fold" | "base">, lum: readonly number[]): number {
  if (m.fold <= m.base) return 0;
  const want = lumaAt(lum, m.base);
  const got = lumaAt(lum, m.fold);
  if (got <= want || got <= 0) return 0;
  return Math.min(SHADE_MAX, 1 - want / got);
}
