/*
 * The Heartbeat line as numbers: where it runs, how much room it has above and below along its length, the beat
 * pulses on their way out from the cover, and the height of the line at every sample. The room is measured once per
 * layout; the heights are a pure function of the signal, the pulses and the flow.
 */

// -- Local Imports --
import { TAU, band, clamp } from "../shared/lines";

// -- Type Imports --
import type { Room } from "../shared/lines";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

// Px between two samples of the line, seconds a spike takes to reach the end of the line, and px per tooth.
export const STEP = 2;
export const TRAVEL = 0.9;
const LAM = 19;

export interface Trace {
  // The y the line rests on.
  base: number;
  // The room above and below the line at each sample, already ramped toward each obstacle.
  up: Float32Array;
  down: Float32Array;
  // Where the spikes leave the line: the cover's edges when it is the centrepiece, its centre when not.
  ox0: number;
  ox1: number;
  lenL: number;
  lenR: number;
  // The height a full tooth or spike is sized from.
  H0: number;
}

export interface Pulse {
  age: number;
  w: number;
  // A resting pulse of the idle, which no beat weight grows.
  own: boolean;
}

/** Lays the line in the room: at the clearest height near the cover's middle, with the room it has along its length. */
export function layTrace(L: Room): Trace {
  const c = L.cover;
  const B = L.b;
  const rects = L.hush.concat(L.center ? [] : [L.tile]);
  // The best height between y0 and y1: the most clearance from the words, leaning toward the cover's middle.
  const seek = (y0: number, y1: number, most: number) => {
    let best: { s: number; y: number; clr: number } | null = null;
    for (let y = y0; y <= y1; y += 4) {
      let clr = Math.min(most, y - B.y0 - 10, B.y1 - y - 10);
      for (const r of rects) clr = Math.min(clr, y < r[1] ? r[1] - y : y > r[1] + r[3] ? y - r[1] - r[3] : -20);
      const s = clr - Math.abs(y - c.cy) * 0.2;
      if (!best || s > best.s) best = { s, y, clr };
    }
    return best;
  };
  let best = seek(c.y + c.h * 0.25, c.y + c.h * 0.8, 70);
  // A tall block of words, or the lyric box, leaves no clear height near the middle: look further, across the
  // cover when it is the centrepiece and across the whole room when it is not.
  if (!best || best.clr < 28) best = L.center ? seek(c.y + 14, c.y + c.h - 14, 44) : seek(B.y0 + 40, B.y1 - 34, 44);
  const base = best ? best.y : c.cy;
  const n = Math.ceil(L.W / STEP) + 1;
  const up = new Float32Array(n);
  const down = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * STEP;
    let u = base - B.y0 - 12;
    let d = B.y1 - base - 4;
    for (const r of rects) {
      if (x < r[0] - 16 || x > r[0] + r[2] + 16) continue;
      if (r[1] + r[3] <= base) u = Math.min(u, base - r[1] - r[3] - 12);
      else if (r[1] >= base) d = Math.min(d, r[1] - base - 12);
      else {
        u = 0;
        d = 0;
      }
    }
    up[i] = Math.max(0, u);
    down[i] = Math.max(0, d);
  }
  // Ramp the room toward each obstacle, so the line leans away from it instead of being cut flat.
  for (const a of [up, down]) {
    for (let i = 1; i < n; i++) a[i] = Math.min(a[i], a[i - 1] + STEP * 1.4);
    for (let i = n - 2; i >= 0; i--) a[i] = Math.min(a[i], a[i + 1] + STEP * 1.4);
  }
  const ox0 = L.center ? c.x : c.cx;
  const ox1 = L.center ? c.x + c.w : c.cx;
  return {
    base,
    up,
    down,
    ox0,
    ox1,
    lenL: Math.max(40, ox0 - B.x0),
    lenR: Math.max(40, B.x1 - ox1),
    H0: Math.min(250, (B.y1 - B.y0) * 0.36),
  };
}

/** A pulse already on its way, so a first frame shows what the scene is. */
export const seedPulses = (): Pulse[] => [{ age: 0.26, w: 0.55, own: true }];

/**
 * Steps the pulses by `dt`: a beat starts one, and while it is young it grows into the beat weight as the bass lands.
 * Without the music a resting pulse leaves every 2.6 s. Returns the idle clock.
 */
export function stepPulses(pulses: Pulse[], s: VisualSignal, live: boolean, idle: number, dt: number): number {
  if (live && s.beat > 0) pulses.push({ age: 0, w: clamp(0.3 + 0.5 * s.beat, 0.3, 1.1), own: false });
  let next = 0;
  if (!live) {
    next = idle + dt;
    if (next > 2.6) {
      next = 0;
      pulses.push({ age: 0, w: 0.42, own: true });
    }
  }
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i];
    if (!p.own && p.age < 0.16) p.w = Math.max(p.w, clamp(0.3 + 0.9 * s.beatWeight, 0.3, 1.5));
    p.age += dt;
    if (p.age > TRAVEL * 1.25) pulses.splice(i, 1);
  }
  return next;
}

// The beat complex along the line: a small dip, the spike, a deeper dip, and a low wave trailing behind.
function complex(z: number): number {
  return (
    Math.exp((-z * z) / 0.07) -
    0.3 * Math.exp((-(z + 0.6) * (z + 0.6)) / 0.05) -
    0.17 * Math.exp((-(z - 0.55) * (z - 0.55)) / 0.05) +
    0.15 * Math.exp((-(z + 2.7) * (z + 2.7)) / 0.7)
  );
}

/**
 * The line's lift above its base at every sample, into `out`: the spectrum as teeth, bass beside the cover and highs
 * at the ends, each third standing taller with its motion field, plus every pulse on its way. Never past the room.
 */
export function lineHeights(T: Trace, s: VisualSignal, pulses: readonly Pulse[], flow: number, out: Float32Array) {
  const m = [s.bassMotion, s.midMotion, s.highMotion];
  const { H0, ox0, ox1, lenL, lenR, up, down } = T;
  for (let i = 0; i < up.length; i++) {
    const x = i * STEP;
    let dist = 0;
    let u = 0;
    let len = lenL;
    if (x < ox0) {
      dist = ox0 - x;
      u = dist / lenL;
    } else if (x > ox1) {
      dist = x - ox1;
      len = lenR;
      u = dist / lenR;
    }
    const g = u * 2;
    const mot = g < 1 ? m[0] + (m[1] - m[0]) * g : m[1] + (m[2] - m[1]) * Math.min(1, g - 1);
    const ph = dist / LAM - flow * 2.4;
    const sn = Math.sin(ph * TAU);
    const drive = band(s.bands, u * 23) * (0.3 + 1.1 * mot);
    // Soft-limited above 0.62, so the tallest teeth stay teeth.
    const teeth = drive < 0.62 ? drive : 0.62 + 0.2 * Math.tanh((drive - 0.62) / 0.2);
    let d = teeth * sn * sn * sn * (0.62 + 0.38 * Math.sin(ph * TAU * 0.37 + 1)) * H0 * 0.6;
    for (const p of pulses) {
      // Each side is crossed in the same time, so a short side shows the spike as long as a long one.
      const r = (p.age / TRAVEL) * len - 10;
      const wd = clamp(len * 0.06, 11, 24);
      const z = (dist - r) / wd;
      if (z > -6 && z < 3) d += H0 * 1.15 * p.w * Math.exp(-p.age / 0.7) * complex(z);
    }
    // Where the room is short the whole line is scaled down, so a spike keeps its point under the words.
    const lim = d > 0 ? up[i] : down[i];
    d *= Math.min(1, lim / (H0 * 1.25));
    out[i] = lim > 1 ? lim * Math.tanh(d / lim) : 0;
  }
}
