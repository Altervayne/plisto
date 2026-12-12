/*
 * The wheel's motion: how far it has turned, how the pens ride their spokes with the bands, the notch a beat turns it
 * at once and the beads a beat leaves on the line. Brightness is not touched here; the beat and the bands only move.
 */

// -- Local Imports --
import { HOLES, penAt, spin } from "./toy";
import { LIFE, clear, push } from "./trail";
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { Toy } from "./toy";
import type { Trail } from "./trail";

/** A bead a beat leaves where a pen stood. */
export interface Mark {
  x: number;
  y: number;
  j: number;
  at: number;
  w: number;
}

export interface Roll {
  // The turn of the wheel round the ring, in radians, and the clock the line fades against.
  th: number;
  clock: number;
  // Turn still owed to a beat, and the pens' flare after it.
  notch: number;
  flare: number;
  hole: number[];
  marks: Mark[];
}

// The most beads kept per pen, and the longest frame the roll steps over in one go.
const MARKS = 40;
const MAX_DT = 0.25;

export function createRoll(): Roll {
  return { th: 0, clock: 0, notch: 0, flare: 0, hole: HOLES.slice(), marks: [] };
}

const pensAt = (T: Toy, R: Roll, angle: number): [number, number][] => [0, 1, 2].map((j) => penAt(T, j, angle, R.hole[j]));

/** Re-lays the line as the wheel would have left it at rest, and drops the beads: they belong to the old layout. */
export function reseed(R: Roll, T: Toy, tr: Trail) {
  R.marks.length = 0;
  clear(tr);
  const rate = 0.9;
  const stepA = 0.05 / spin(T);
  const n = Math.min(tr.xy[0].length / 2 - 1, Math.floor((LIFE * rate) / stepA));
  for (let i = n; i >= 0; i--) push(tr, pensAt(T, R, R.th - i * stepA), R.clock - (i * stepA) / rate);
}

/** Steps the wheel by `dt`: the notch a beat turns at once, the roll with the loudness, the pens along their spokes. */
export function stepRoll(R: Roll, T: Toy, tr: Trail, s: VisualSignal, live: boolean, playing: boolean, elapsed: number) {
  const dt = Math.min(elapsed, MAX_DT);
  const grp = [s.bass, s.mid, s.high];
  const e = ease(dt, 0.55);
  if (live && s.beat > 0) {
    const w = clamp(0.4 + 0.5 * s.beat, 0.4, 1.2);
    R.notch += 0.05 * w;
    R.flare = w;
    const at = pensAt(T, R, R.th);
    for (let j = 0; j < 3; j++) R.marks.push({ x: at[j][0], y: at[j][1], j, at: R.clock, w: w * (j === 0 ? 1 : 0.6) });
    while (R.marks.length > MARKS * 3) R.marks.shift();
  }
  R.flare *= Math.exp(-dt / 0.22);
  const jump = R.notch * ease(dt, 0.05);
  R.notch -= jump;
  const rate = (0.55 + 1.1 * s.loudness) * (playing ? 1 : 0.3);
  const turn = rate * dt + jump;
  // Sub-steps keep the line round when a frame is long.
  const sub = Math.max(1, Math.ceil((turn * spin(T)) / 0.07));
  const k = 1 - Math.pow(1 - e, 1 / sub);
  for (let i = 1; i <= sub; i++) {
    for (let j = 0; j < 3; j++) R.hole[j] += (HOLES[j] * (0.8 + 0.3 * clamp(grp[j] * 1.5, 0, 1)) - R.hole[j]) * k;
    push(tr, pensAt(T, R, R.th + (turn * i) / sub), R.clock + (dt * i) / sub);
  }
  R.th += turn;
  R.clock += dt;
}
