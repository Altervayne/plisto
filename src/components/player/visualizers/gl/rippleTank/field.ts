/*
 * Ripple Tank as numbers: where the two sources stand, the strength of each, the phase the wave trains run on, and the
 * rings dropped at a source on the beat, which alternate between the two. Everything the shader reads is advanced here;
 * the shader keeps nothing from frame to frame.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type Pt = [number, number];

export interface Ring {
  at: Pt;
  age: number;
  w: number;
}

export interface Sources {
  at: [Pt, Pt];
  // Half the distance between the sources, the scale the two sides of the tank take their colours over.
  sep: number;
}

// Rings the shader holds at once; ring crests cross the field at RING_SPEED css px a second for RING_LIFE seconds.
export const MAX_RINGS = 8;
export const RING_SPEED = 290;
export const RING_LIFE = 2.2;

// Gap left between a lyric box and the source beside it, css px.
const BOX_GAP = 14;

/**
 * The sources: on the left and right edges of a centred cover, free about the anchor in the corner place, and on the
 * side edges of a block of words that sits over the middle.
 */
export function layoutSources(L: Room): Sources {
  const c = L.cover;
  let sep = L.center ? c.w * 0.5 + 3 : c.w * 0.3;
  let at: [Pt, Pt] = [[c.cx - sep, c.cy], [c.cx + sep, c.cy]];
  const over = L.hard.find((r) => c.cx > r[0] && c.cx < r[0] + r[2] && c.cy > r[1] && c.cy < r[1] + r[3]);
  if (over) {
    sep = over[2] * 0.5 + BOX_GAP;
    const cy = over[1] + over[3] / 2;
    at = [[over[0] - BOX_GAP, cy], [over[0] + over[2] + BOX_GAP, cy]];
  }
  return { at, sep };
}

/** One step of the source strengths: bass drives the first, the louder of mids and highs the second. */
export function stepAmps(amp: [number, number], s: VisualSignal, dt: number) {
  const e = ease(dt, 0.3);
  amp[0] += (0.3 + 0.7 * clamp(s.bass * 1.5, 0, 1) - amp[0]) * e;
  amp[1] += (0.3 + 0.7 * clamp(Math.max(s.mid, s.high) * 1.7, 0, 1) - amp[1]) * e;
}

/** The phase the wave trains run on: faster with the level, slow when paused. */
export function stepPhase(ph: number, s: VisualSignal, playing: boolean, dt: number): number {
  return ph + dt * (2.2 + 6 * s.level) * (playing ? 1 : 0.3);
}

/**
 * Ages the rings, drops one at the next source on a beat and retires the old ones. Returns which source drops the
 * next ring.
 */
export function stepRings(rings: Ring[], at: readonly [Pt, Pt], turn: number, s: VisualSignal, live: boolean, dt: number): number {
  let next = turn;
  if (live && s.beat > 0) {
    rings.push({ at: at[turn], age: 0, w: clamp(0.45 + 0.55 * s.beat, 0.4, 1.4) });
    next = 1 - turn;
    if (rings.length > MAX_RINGS) rings.shift();
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.age += dt;
    if (r.age > RING_LIFE) rings.splice(i, 1);
  }
  return next;
}

/** The rings as the shader's uniform: x, y, radius, strength for each, the strength fading over the ring's life. */
export function packRings(rings: readonly Ring[], out: Float32Array) {
  out.fill(0);
  rings.forEach((r, i) => {
    out[i * 4] = r.at[0];
    out[i * 4 + 1] = r.at[1];
    out[i * 4 + 2] = r.age * RING_SPEED;
    out[i * 4 + 3] = r.w * Math.pow(1 - r.age / RING_LIFE, 0.8);
  });
}
