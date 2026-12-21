/*
 * Chart's moving parts: four galvanometer pens and the paper under them. Each pen is an under-damped second-order
 * motor toward its channel (bass, mids, highs, loudness), so a jump overshoots and rings. Each arm has end stops that
 * keep its tip on the paper; it eases into a stop and rides it. The paper advances at a fixed speed while playing,
 * and every pixel of paper that passes the pens keeps each pen's position and speed, plus the event pen's beat tick,
 * in a ring buffer.
 *
 * The bands come from `analogBands` and the beat reads 0 under Calm, so Calm frames follow the loudness alone. A new
 * track starts a fresh chart. A still fills the paper with the pens run over a fixed seeded passage, the same every
 * time, so the rest picture shows a written chart.
 */

// -- Local Imports --
import { LANES } from "./layout";
import { seeded } from "../shared/analog";
import { TAU, band, clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { Frame } from "../kit";

/** The paper the buffer holds, in pixels: more than any stage is wide. */
export const HISTORY = 3000;
// Paper speed in px per second.
const SPEED = 64;
// Pen motor: natural frequency, damping ratio, sub-steps per frame.
const W0 = TAU * 3.2;
const ZETA = 0.32;
const SUB = 4;
// How far before its stop, in pen units, an arm starts to ease into it.
const KNEE = 0.08;
// The seeded passage a still is written from: its step and its tempo.
const STILL_DT = 1 / 60;
const STILL_BEAT = 0.5;

/** Each pen's travel as [low, high] in pen units, so its tip stays on the paper. */
export type PenStops = readonly (readonly [number, number])[];

export interface ChartPens {
  // Paper run so far, in px.
  off: number;
  // The motor's own position and speed, and where the tip sits once the stops have their say.
  pen: Float64Array;
  vel: Float64Array;
  at: Float64Array;
  // The reading lamp, on the eased loudness.
  lamp: number;
  // The event pen's kick.
  ev: number;
  // Per pen its position, then the event pen last; per pen its speed.
  hist: Float32Array[];
  speed: Float32Array[];
  trackSeq: number;
  seeded: boolean;
}

export function createChartPens(): ChartPens {
  return {
    off: 0,
    pen: new Float64Array(LANES).fill(0.5),
    vel: new Float64Array(LANES),
    at: new Float64Array(LANES).fill(0.5),
    lamp: 0.4,
    ev: 0,
    hist: Array.from({ length: LANES + 1 }, () => new Float32Array(HISTORY)),
    speed: Array.from({ length: LANES }, () => new Float32Array(HISTORY)),
    trackSeq: -1,
    seeded: false,
  };
}

/** A pen position held inside its stops: unchanged in the middle, easing toward a stop over the last KNEE. */
export function againstStops(v: number, lo: number, hi: number): number {
  const k = Math.min(KNEE, (hi - lo) / 2);
  if (v > hi - k) return hi - k * Math.exp(-(v - (hi - k)) / k);
  if (v < lo + k) return lo + k * Math.exp(-(lo + k - v) / k);
  return v;
}

/** What each pen writes: the bass, mids and highs from the bands, and the loudness. */
function targets(b: ArrayLike<number>, loudness: number): number[] {
  const lo = (band(b, 0) + band(b, 2) + band(b, 4)) / 3;
  const mid = (band(b, 7) + band(b, 10) + band(b, 13)) / 3;
  const hi = (band(b, 16) + band(b, 19) + band(b, 22)) / 3;
  return [lo, mid, clamp(hi * 1.5, 0, 1), loudness];
}

/** One step of the motors toward `want`, the event pen, and the paper when it runs. */
function advance(p: ChartPens, want: readonly number[], dt: number, beat: number, run: boolean, stops: PenStops) {
  const h = dt / SUB;
  for (let s = 0; s < SUB; s++) {
    for (let k = 0; k < LANES; k++) {
      p.vel[k] += (W0 * W0 * (want[k] - p.pen[k]) - 2 * ZETA * W0 * p.vel[k]) * h;
      p.pen[k] = clamp(p.pen[k] + p.vel[k] * h, -0.15, 1.15);
    }
  }
  for (let k = 0; k < LANES; k++) p.at[k] = againstStops(p.pen[k], stops[k][0], stops[k][1]);
  if (beat > 0) p.ev = Math.min(1.4, 0.4 + 0.6 * beat);
  p.ev = Math.max(0, p.ev - dt * 7);
  const prev = p.off;
  if (run) p.off += SPEED * dt;
  for (let x = Math.floor(prev); x < Math.floor(p.off); x++) {
    const i = x % HISTORY;
    for (let k = 0; k < LANES; k++) {
      p.hist[k][i] = p.at[k];
      p.speed[k][i] = Math.abs(p.vel[k]);
    }
    p.hist[LANES][i] = p.ev;
  }
}

/** Writes a full paper from a fixed seeded passage: a steady beat with accents, phrasing mids, busy highs. */
function writeStill(p: ChartPens, stops: PenStops) {
  const r = seeded(97);
  p.off = 0;
  p.ev = 0;
  p.pen.fill(0.45);
  p.vel.fill(0);
  let since = 0;
  let accent = 0.6;
  let mid = 0.45;
  let hi = 0.3;
  for (let t = 0; p.off < HISTORY; t += STILL_DT) {
    since += STILL_DT;
    let beat = 0;
    if (since >= STILL_BEAT) {
      since -= STILL_BEAT;
      accent = 0.45 + 0.5 * r();
      beat = accent;
    }
    mid += (0.42 + 0.18 * Math.sin(t * 0.7) + (r() - 0.5) * 0.5 - mid) * 0.08;
    hi += (0.28 + (r() - 0.5) * 0.7 - hi) * 0.25;
    const loud = 0.55 + 0.15 * Math.sin(t * 0.21) + 0.06 * Math.sin(t * 0.9);
    const want = [0.3 + accent * 0.6 * Math.exp(-since / 0.12), mid, clamp(hi * 1.5, 0, 1), loud];
    advance(p, want, STILL_DT, beat, true, stops);
  }
}

/** Steps the pens and the paper by the frame's `dt`; `b` holds the bands from `analogBands`. */
export function stepPens(p: ChartPens, f: Pick<Frame, "sig" | "dt" | "playing" | "still" | "trackSeq">, b: ArrayLike<number>, stops: PenStops) {
  const { sig, dt } = f;
  if (p.trackSeq !== f.trackSeq) {
    p.trackSeq = f.trackSeq;
    p.off = 0;
    p.ev = 0;
  }
  if (f.still) {
    p.seeded = true;
    p.lamp = sig.loudness;
    writeStill(p, stops);
    return;
  }
  const want = targets(b, sig.loudness);
  if (!p.seeded) {
    p.seeded = true;
    p.lamp = sig.loudness;
    for (let k = 0; k < LANES; k++) {
      p.pen[k] = want[k];
      p.vel[k] = 0;
      p.at[k] = againstStops(want[k], stops[k][0], stops[k][1]);
    }
    p.ev = 0;
    return;
  }
  p.lamp += (sig.loudness - p.lamp) * ease(dt, 0.6);
  advance(p, want, dt, sig.drive > 0 && f.playing ? sig.beat : 0, f.playing, stops);
}
