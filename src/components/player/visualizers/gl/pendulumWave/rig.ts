/*
 * The Pendulum Wave rig as numbers: two rows of pendulums hung from a rail, one each side of the cover and the words,
 * the swing each may take, and the motion that holds a swing near its target. Pendulum k makes k more swings than the
 * longest in one cycle, so the row drifts out of step into a wave and back. The room is measured once per layout.
 */

// -- Local Imports --
import { TAU, clamp } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";

// Pendulums in the longest swing count, the swings per second of the longest, px between two strings, and the
// positions kept per streak.
const N0 = 20;
const F0 = 0.4;
const GAP = 12;
export const HIST = 7;
// Seconds into the cycle a row starts, so it is already out of step on the first frame.
const T0 = 13.5;

export interface Pendulum {
  // Where the string hangs, its length and its angular rate in rad/s.
  px: number;
  len: number;
  w: number;
  side: -1 | 1;
  // The widest angle it may swing to.
  cap: number;
  th: number;
  v: number;
  // Its place along the row, 0 at the cover and 1 at the far end.
  u: number;
  x: number;
  y: number;
  // The last positions of the bob, as x and y pairs.
  hist: number[];
}

export interface Rig {
  rail: number;
  rows: Pendulum[][];
}

/** The widest angle a pendulum hung at `px` may swing to: the bob stays on the stage and off every block of words and control at its height. */
function capAt(L: Room, rail: number, px: number, len: number): number {
  let cap = Math.min(0.5, Math.asin(clamp(Math.min(px - 26, L.W - 26 - px) / len, 0.03, 0.48)));
  for (const q of L.hush.concat(L.ctl)) {
    if (rail + len < q[1] - 12 || rail + len * 0.86 > q[1] + q[3] + 12) continue;
    const gap = px < q[0] ? q[0] - px : px > q[0] + q[2] ? px - q[0] - q[2] : 0;
    cap = Math.min(cap, Math.asin(clamp((gap - 14) / len, 0.02, 0.48)));
  }
  return cap;
}

function layRow(L: Room, rail: number, lmax: number, side: -1 | 1, edge: number, room: number): Pendulum[] {
  const n = clamp(Math.floor((room - 34) / GAP), 0, 36);
  const out: Pendulum[] = [];
  for (let k = 0; k < n; k++) {
    const len = lmax * Math.pow(N0 / (N0 + k), 2);
    const w = (TAU * F0 * (N0 + k)) / N0;
    const px = edge + side * (GAP * 0.5 + k * GAP);
    out.push({
      px,
      len,
      w,
      side,
      cap: capAt(L, rail, px, len),
      th: side * 0.15 * Math.cos(w * T0),
      v: -side * 0.15 * w * Math.sin(w * T0),
      u: n > 1 ? k / (n - 1) : 0,
      x: px,
      y: rail + len,
      hist: [],
    });
  }
  return out;
}

/** Hangs the rows in the room: the rail clear of anything above, the strings down to the seek bar, and the rows either side of the cover. */
export function layRig(L: Room): Rig {
  const c = L.cover;
  const B = L.b;
  let bl = c.cx;
  let br = c.cx;
  let rail = 22;
  if (L.center) {
    bl = c.x;
    br = c.x + c.w;
    for (const q of L.hard) {
      bl = Math.min(bl, q[0]);
      br = Math.max(br, q[0] + q[2]);
    }
    bl -= 12;
    br += 12;
  } else {
    for (const q of L.hard) if (q[0] < B.x1 && q[0] + q[2] > B.x0) rail = Math.max(rail, q[1] + q[3] + 26);
  }
  const lmax = B.y1 - rail - 26;
  const reach = L.center ? 1e4 : Math.min(460, (B.x1 - B.x0) / 2 - 10);
  // In the Player the two rows are the same width, so the cover sits between a matched pair.
  const even = L.masked && L.center ? Math.min(bl - B.x0, B.x1 - br) : reach;
  return {
    rail,
    rows: [
      layRow(L, rail, lmax, -1, bl, Math.min(reach, even, bl - B.x0)),
      layRow(L, rail, lmax, 1, br, Math.min(reach, even, B.x1 - br)),
    ],
  };
}

/**
 * Advances one pendulum by `dt`. A beat's `push` kicks it outward; its energy is held near the target swing, a small
 * push when low and a small drag when high, and the swing never passes its cap.
 */
export function stepPendulum(p: Pendulum, dt: number, target: number, push: number) {
  const a = Math.min(target, p.cap);
  const n = 2;
  const h = dt / n;
  p.v += push * p.side * p.w * a;
  for (let i = 0; i < n; i++) {
    const e = (p.th * p.th + (p.v / p.w) * (p.v / p.w)) / (a * a);
    p.v += (-p.w * p.w * p.th - 1.1 * (e - 1) * p.v) * h;
    p.th += p.v * h;
  }
  if (Math.abs(p.th) > p.cap) {
    p.th = Math.sign(p.th) * p.cap;
    if (p.v * p.th > 0) p.v = 0;
  }
}

/** Steps every pendulum and places its bob. */
export function stepRig(rig: Rig, dt: number, target: number, push: number) {
  for (const row of rig.rows) {
    for (const p of row) {
      stepPendulum(p, dt, target, push);
      p.x = p.px + p.len * Math.sin(p.th);
      p.y = rig.rail + p.len * Math.cos(p.th);
      p.hist.push(p.x, p.y);
      if (p.hist.length > HIST * 2) p.hist.splice(0, 2);
    }
  }
}

/** A swing of `0.07 + 0.11 * loudness` radians while playing, a quiet one when not. */
export const swingTarget = (loudness: number, playing: boolean) => (playing ? 0.07 + 0.11 * loudness : 0.06);

/** The push of a beat of strength `beat`, 0 when nothing starts from one. */
export const beatPush = (beat: number, live: boolean) => (live && beat > 0 ? clamp(0.35 + 0.45 * beat, 0.3, 1) : 0);
