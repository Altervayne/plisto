/*
 * The sort behind Pixel Sort, on typed arrays at 256 px. Every column runs a real odd-even sort, a few passes a
 * frame, so pixels move one row at a time. Only pixels whose key passes the column's threshold take part, and the
 * runs are cut on the cover as it was, so dark shapes hold while the light pours down past them. Healing runs the
 * same sort on each pixel's home row, so the cover sorts itself back together.
 *
 * The envelopes follow the Cyber rule: the bands, the beat, the surge and the cut enter only while the gain is
 * above 0, so under Calm and while paused only the loudness moves, and that alone stays under the sort's start.
 */

// -- Local Imports --
import { boxBlur, letterAt } from "../shared/coverPlay";
import { clamp, ease } from "../shared/lines";
import { cyberBands, cyberGain } from "../cyber";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** The side of the sorted picture, in px. */
export const SORT_SIZE = 256;

export interface PixelSort {
  // Column-major: perm[x * N + y] is the cover row now shown at row y of column x.
  perm: Int32Array;
  // 1 on a pixel that swapped, decaying; the part of the picture that glows.
  heat: Float32Array;
  // The sort key of each cover pixel, column-major like perm.
  key: Float32Array;
  acc: Float32Array;
  burst: Float32Array;
  parity: Uint8Array;
  bands: Float32Array;
  lv: number;
  surge: number;
  cut: number;
  // 1 while playing, easing to a dim hold when paused.
  wake: number;
  // The write head's progress across the tile, 0..1, or -1 when none is crossing.
  head: number;
  dir: number;
  headAmp: number;
}

export function createSortState(): PixelSort {
  const N = SORT_SIZE;
  const perm = new Int32Array(N * N);
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) perm[x * N + y] = y;
  return {
    perm,
    heat: new Float32Array(N * N),
    key: new Float32Array(N * N),
    acc: new Float32Array(N),
    burst: new Float32Array(N),
    parity: new Uint8Array(N),
    bands: new Float32Array(24),
    lv: 0,
    surge: 0,
    cut: 0,
    wake: 1,
    head: -1,
    dir: 1,
    headAmp: 0,
  };
}

/**
 * Puts every pixel home and keys a new cover from its stretched luma (`norm`, row-major, top row first) and its
 * lettering zone. The key is the luma with the grain smoothed out, so a low-contrast cover sorts its real shapes in
 * long runs; a pixel clearly darker than round it is a stroke and keeps its own value, and lettering is keyed low,
 * so a title holds until a surge.
 */
export function keySort(s: PixelSort, norm: Float32Array, zone: Float32Array) {
  const N = SORT_SIZE;
  const soft = boxBlur(norm, N, 2);
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      const i = y * N + x;
      const raw = norm[i];
      const z = letterAt(zone, (x + 0.5) / N, (y + 0.5) / N);
      s.perm[x * N + y] = y;
      s.key[x * N + y] = (raw < soft[i] - 0.15 ? raw : soft[i]) * (1 - 0.82 * z);
    }
  }
  s.heat.fill(0);
}

/** One odd-even pass on column x: by key inside the threshold's runs, or by home row everywhere. */
export function pass(s: PixelSort, x: number, thr: number, byHome: boolean) {
  const N = SORT_SIZE;
  const { perm, heat, key } = s;
  const o = x * N;
  for (let y = s.parity[x]; y < N - 1; y += 2) {
    const a = o + y;
    const b = a + 1;
    const pa = perm[a];
    const pb = perm[b];
    const swap = byHome ? pa > pb : key[a] > thr && key[b] > thr && key[o + pa] > key[o + pb];
    if (swap) {
      perm[a] = pb;
      perm[b] = pa;
      heat[a] = 1;
      heat[b] = 1;
    }
  }
  s.parity[x] ^= 1;
}

export interface SortStep {
  // The head's position across the tile this frame, 0..1, or -1.
  headX: number;
  // The eased loudness after a cut, 0..1.
  level: number;
}

/** Steps the envelopes, the write head and every column's passes by one frame. */
export function stepSort(s: PixelSort, sig: VisualSignal, playing: boolean, t: number, dt: number): SortStep {
  const N = SORT_SIZE;
  const gain = cyberGain(sig, playing);
  cyberBands(s.bands, sig, gain, dt);
  // Loudness, not level: level sits near the top on any loud master, loudness tells the intro from the drop.
  // Under Calm the loudness alone stays under the sort's start, so a Calm frame is the cover.
  const want = playing ? clamp((sig.loudness - 0.22) / 0.5, 0, 1) : 0;
  s.lv += ((gain > 0 ? want : Math.min(want, 0.15)) - s.lv) * ease(dt, 0.5);
  s.wake += ((playing ? 1 : 0.55) - s.wake) * ease(dt, 0.5);
  if (gain > 0 && sig.beat > 0 && s.head < 0) {
    s.head = 0;
    s.dir = -s.dir;
    s.headAmp = Math.min(1.3, (0.5 + 0.6 * sig.beat) * Math.min(1.3, gain));
  }
  if (gain > 0 && sig.surge > 0) s.surge = Math.min(1, sig.surge * 1.5);
  if (gain > 0 && sig.cut > 0) {
    s.cut = 1;
    s.surge = 0;
  }
  if (!playing) s.cut = Math.max(s.cut, 0.6);
  s.surge *= Math.exp(-dt / 1.6);
  s.cut *= Math.exp(-dt / 1.6);

  // The head crosses in about a third of a second; the columns it passes get their burst.
  let headX = -1;
  if (s.head >= 0) {
    const from = Math.floor(s.head * N);
    s.head += dt / 0.32;
    const to = Math.min(N, Math.floor(s.head * N));
    for (let q = from; q < to; q++) {
      const x = s.dir > 0 ? q : N - 1 - q;
      s.burst[x] = Math.max(s.burst[x], s.headAmp);
    }
    headX = s.dir > 0 ? s.head : 1 - s.head;
    if (s.head >= 1) s.head = -1;
  }

  const level = clamp(s.lv * (1 - s.cut), 0, 1);
  // The loud end of the level: only here do the runs reach further and arrive faster, so a quiet passage is untouched.
  const loud = clamp((level - 0.45) / 0.45, 0, 1);
  const hk = Math.exp(-dt / 0.35);
  const { heat } = s;
  for (let i = 0; i < heat.length; i++) heat[i] *= hk;
  for (let x = 0; x < N; x++) {
    const band = s.bands[clamp(Math.round((23 * x) / (N - 1)), 0, 23)];
    // A beat in a quiet passage only grazes the cover; at the drop it tears it open.
    const b = s.burst[x] * (0.15 + 0.85 * level);
    // The bands only add to a passage that is already loud, so the intro holds the cover whole.
    const push = clamp(1.3 * level + (0.5 + 0.2 * loud) * band * clamp(level * 2.5, 0, 1) + 1.0 * b + s.surge, 0, 1.5);
    // Each column cuts at its own height: mostly a slow wave across the columns, so neighbours melt together
    // into bands, with a little grit.
    const hx = Math.sin(x * 127.1 + 31.7) * 43758.5453;
    const grit = hx - Math.floor(hx);
    const rnd = 0.5 + 0.38 * Math.sin(x * 0.11 + 1.3) * Math.sin(x * 0.037 + 0.4) + 0.3 * (grit - 0.5);
    const drift = 0.06 * Math.sin(x * 0.21 + t * 0.9) + 0.04 * Math.sin(x * 0.053 - t * 0.4);
    // The darkest third holds unless a surge melts it, so the subject keeps its shape at the drop.
    const rest = 0.26 - 0.06 * loud;
    const floor = rest - (rest - 0.02) * s.surge;
    const thr = clamp(1.2 - (1 + 0.14 * loud) * push + 0.3 * (rnd - 0.5) + drift, floor, 1);
    // Passes per second: a run the length of the column needs N passes to sort end to end.
    const sortRate = push > 0.2 ? 60 + (320 + 170 * loud) * push + 1500 * b : 0;
    const healRate = 70 + 220 * s.cut + (80 * clamp(0.35 - push, 0, 0.35)) / 0.35;
    s.acc[x] += sortRate * dt;
    while (s.acc[x] >= 1) {
      pass(s, x, thr, false);
      s.acc[x] -= 1;
    }
    // Healing gives way while the column is pushed hard, so a loud drop stays melted instead of shimmering.
    const heal = healRate * dt * clamp(1 - push * 2.5, 0, 1);
    for (let k = Math.floor(heal + ((x * 0.618 + t * 7) % 1)); k > 0; k--) pass(s, x, 0, true);
    s.burst[x] *= Math.exp(-dt / 0.35);
  }
  return { headX, level };
}
