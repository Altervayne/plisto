/*
 * The Lissajous ribbon's motion: which figure it lies in and the crossfade between two, the roll a beat gives the
 * whole ribbon, the swell of it, and the slow drift of its phase. The figure follows the loudness slowly, a surge
 * jumps to the densest and a cut falls to the simplest. None of it touches the light.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";
import { FIGURES } from "./fit";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** Seconds a figure takes to give way to the next, and the shortest a figure holds without a surge or cut. */
export const CROSSFADE = 1.3;
export const HOLD = 5;

export interface Motion {
  // The phase the strands drift on, and the roll a beat adds on top of it.
  delta: number;
  roll: number;
  rollTo: number;
  // The figure in front, the one fading out, and how far the crossfade has run (1 is done).
  cur: number;
  prev: number;
  fade: number;
  hold: number;
  punch: number;
  slow: number;
}

export function newMotion(): Motion {
  return { delta: 0.6, roll: 0, rollTo: 0, cur: 1, prev: 1, fade: 1, hold: 0, punch: 0, slow: 0.3 };
}

/** Advances the motion by `dt` seconds of signal. */
export function stepMotion(m: Motion, s: VisualSignal, live: boolean, playing: boolean, dt: number) {
  m.slow += (s.loudness - m.slow) * ease(dt, 2.2);
  m.hold += dt;
  let want = clamp(Math.floor(m.slow * 4.4 - 0.4), 0, FIGURES.length - 1);
  let now = false;
  if (live && s.surge > 0) {
    want = FIGURES.length - 1;
    now = true;
  }
  if (live && s.cut > 0) {
    want = 0;
    now = true;
  }
  if (want !== m.cur && (m.hold > HOLD || now) && m.fade >= 1) {
    m.prev = m.cur;
    m.cur = want;
    m.fade = 0;
    m.hold = 0;
  }
  m.fade = Math.min(1, m.fade + dt / CROSSFADE);
  if (live && s.beat > 0) {
    m.rollTo += 0.2 + 0.22 * Math.min(1.4, s.beat);
    m.punch = Math.min(1.4, 0.5 + s.beat);
  }
  m.roll += (m.rollTo - m.roll) * ease(dt, 0.06);
  m.punch *= Math.exp(-dt / 0.24);
  m.delta += dt * (0.08 + 0.3 * s.level) * (playing ? 1 : 0.3);
}

/** How far apart the strands fan in phase. */
export const spreadOf = (m: Motion, s: VisualSignal) => 0.012 + 0.034 * s.swell + 0.008 * m.punch;
