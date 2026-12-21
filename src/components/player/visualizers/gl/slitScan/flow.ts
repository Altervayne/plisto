/*
 * The motion under Slit-scan: a slow current that sways the art, a spring each beat kicks to one side, and the
 * remembered offset and scale of the art at every step, which the rows read back through their own delays. The
 * history steps at a fixed rate from `dt`, so a delay is the same length of time at any frame rate.
 */

// -- Local Imports --
import { band, clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { Home } from "../shared/coverPlay";
import type { MockGeo } from "../shared/mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** Remembered steps, and the step length in seconds. */
export const HIST = 96;
export const STEP = 1 / 60;
/** How many steps behind its row each wake copy reads, nearest first. */
export const WAKE = [5, 11, 18, 27, 38] as const;
export const MAX_ROWS = 640;
// A long stall replays at most this many steps.
const MAX_STEPS = 8;
const SPRING_K = 60;
const SPRING_DAMP = 9;

export interface Flow {
  head: number;
  // Unspent time toward the next step.
  acc: number;
  x: number;
  v: number;
  dir: number;
  phase: number;
  sway: number;
  ripple: number;
  bass: number;
  bands: Float32Array;
  hx: Float32Array;
  hs: Float32Array;
}

export function createFlow(): Flow {
  return {
    head: 0,
    acc: 0,
    x: 0,
    v: 0,
    dir: 1,
    phase: 0,
    sway: 0,
    ripple: 0,
    bass: 0.2,
    bands: new Float32Array(24),
    hx: new Float32Array(HIST),
    hs: new Float32Array(HIST).fill(1),
  };
}

/** The remembered value `d` steps ago, `d` fractional. */
export function remembered(f: Flow, arr: Float32Array, d: number): number {
  const i = Math.floor(d);
  const k = d - i;
  const a = arr[(f.head - i + HIST * 2) % HIST];
  const b = arr[(f.head - i - 1 + HIST * 2) % HIST];
  return a + (b - a) * k;
}

/**
 * The room the wake has on each side of the tile, before the words, the queue or the stage edge. The wider side is
 * held to a little more than the narrower one, so the wake never leans to one side.
 */
export function wakeRoom(geo: Pick<MockGeo, "hush" | "avoid">, hm: Home, w: number): [number, number] {
  let left = hm.x - 8;
  let right = w - (hm.x + hm.w) - 8;
  for (const r of geo.hush.concat(geo.avoid)) {
    if (r[1] > hm.y + hm.h || r[1] + r[3] < hm.y) continue;
    if (r[0] >= hm.x + hm.w * 0.5) right = Math.min(right, r[0] - (hm.x + hm.w) - 22);
    else if (r[0] + r[2] <= hm.x + hm.w * 0.5) left = Math.min(left, hm.x - (r[0] + r[2]) - 22);
  }
  left = Math.max(0, left);
  right = Math.max(0, right);
  return [Math.min(left, right * 1.5 + 30), Math.min(right, left * 1.5 + 30)];
}

type FlowSignal = Pick<VisualSignal, "bands" | "bass" | "level" | "loudness" | "beat" | "beatWeight" | "drive">;

/**
 * Advances the flow by one frame. A beat pushes the art toward the side whose turn it is, softer toward the narrow
 * side and only a rock until the music has filled out; the spring pulls it home.
 */
export function stepFlow(f: Flow, sig: FlowSignal, playing: boolean, dt: number, tileW: number, room: [number, number]) {
  const on = playing && sig.drive > 0;
  for (let i = 0; i < 24; i++) f.bands[i] += (sig.bands[i] - f.bands[i]) * ease(dt, 0.15);
  f.bass += (sig.bass - f.bass) * ease(dt, sig.bass > f.bass ? 0.06 : 0.4);
  f.sway += ((playing ? 0.02 + 0.1 * sig.level : 0) - f.sway) * ease(dt, 1.2);
  f.ripple += ((on ? sig.level : 0) - f.ripple) * ease(dt, 0.8);
  if (on && sig.beat > 0) {
    const side = f.dir > 0 ? room[1] : room[0];
    const wide = Math.max(1, room[0], room[1]);
    const body = 0.25 + 0.75 * clamp((sig.loudness - 0.5) / 0.3, 0, 1);
    const hit = 0.9 + 1.2 * Math.min(1.2, sig.beatWeight + 0.3 * sig.beat);
    f.v += f.dir * body * (0.45 + 0.55 * side / wide) * tileW * hit * Math.min(1.3, sig.drive);
    f.dir = -f.dir;
  }
  const rate = playing ? 0.5 + 0.9 * sig.level : 0;
  const s = 1 + (on ? 0.12 * clamp(f.bass - 0.2, 0, 1) : 0);
  f.acc = Math.min(f.acc + dt, STEP * MAX_STEPS);
  while (f.acc >= STEP) {
    f.acc -= STEP;
    f.phase += STEP * rate;
    f.v += (-SPRING_K * f.x - SPRING_DAMP * f.v) * STEP;
    f.x += f.v * STEP;
    f.head = (f.head + 1) % HIST;
    f.hx[f.head] = f.x + tileW * f.sway * Math.sin(f.phase);
    f.hs[f.head] = s;
  }
}

/**
 * Each row's delay in steps, top row first: set by its band (bass at the foot lags most), then smoothed across
 * its neighbours so the picture bends rather than steps. `tmp` is scratch of at least `rows`.
 */
export function rowDelays(bands: ArrayLike<number>, rows: number, out: Float32Array, tmp: Float32Array) {
  const top = HIST - 2 - WAKE[WAKE.length - 1];
  for (let j = 0; j < rows; j++) {
    const b = band(bands, 23 * (1 - j / (rows - 1)));
    out[j] = clamp(2 + 52 * b * b + 10 * (1 - j / rows), 0, top);
  }
  const passes = Math.round(8 * (rows / 260) ** 2);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < rows; j++) tmp[j] = (out[Math.max(0, j - 1)] + 2 * out[j] + out[Math.min(rows - 1, j + 1)]) / 4;
    out.set(tmp.subarray(0, rows));
  }
}
