/*
 * The Falling Sand simulation. Grains are let go at the top, most under a loud band, fall with a little drift, slide
 * off the smooth solids and come to rest on the bed. It steps `RATE` times a second of `dt`, never by the wall clock,
 * and draws its chances from the grid's own LCG, so the same signal gives the same sand.
 *
 * A beat takes two rows from under a deep bed, loosens its surface so the slopes slide, and lets go a pale gush that
 * lands as a seam. What the gush lets go early is held back after it, so a beat moves the pour in time and adds
 * little sand. Past its depth the bed keeps sinking between beats, so it never climbs the stage.
 */

// -- Local Imports --
import { SEAM, SOLID } from "./solids";
import { band, clamp } from "../shared/lines";

// -- Type Imports --
import type { Sand } from "./solids";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

// Steps a second, the depth the bed keeps as a share of the stage, and the seconds each ink of the strata falls.
const RATE = 90;
const TARGET = 0.27;
const LAYER_SECS = 2;
// How high the bed may stand where it has only a narrow place to stand, as a share of the stage.
const CEILING = 0.4;
// Steps a fresh bed is run before its first frame, and how deep it is laid against `TARGET`.
const PRELAY = 220;
const LAID = 0.72;
// How much a beat's gush lets go, and how much of it is held back after.
const GUSH = 1.5;
const HOLD = 0.8;

const rnd = (S: Sand) => {
  S.seed = (S.seed * 1664525 + 1013904223) >>> 0;
  return S.seed / 4294967296;
};

/**
 * Lays a fresh bed: strata up to a rolling surface near the depth the bed keeps in a loud passage, then runs it on so
 * the air and the sandfalls are there on the first frame.
 */
export function laySand(S: Sand, sig: VisualSignal) {
  const { g, cols, rows } = S;
  S.seed = 9;
  for (let x = 0; x < cols; x++) {
    const h = rows * TARGET * LAID * (0.95 + 0.3 * Math.sin(x * 0.11) + 0.18 * Math.sin(x * 0.037 + 1));
    for (let k = 0; k < h; k++) {
      const i = (rows - 1 - k) * cols + x;
      if (g[i] === SOLID) break;
      const q = k + 2.5 * Math.sin(x * 0.09);
      const layer = Math.floor(q / 9);
      g[i] = q - layer * 9 < 1 && rnd(S) < 0.7 ? SEAM : 1 + (((layer % 3) + 3) % 3) * 3 + Math.floor(rnd(S) * 3);
    }
  }
  S.fill = depth(S);
  for (let k = 0; k < PRELAY; k++) stepSand(S, sig, true);
}

/**
 * How full the bed is: the grains lying in it against the whole stage, or, where the bed has only a narrow place to
 * stand, how high it stands there against its ceiling. The larger of the two.
 */
export function depth(S: Sand): number {
  const { g, cols, rows, roomy } = S;
  const lying = (x: number) => {
    let n = 0;
    for (let y = rows - 1; y >= 0; y--) {
      const v = g[y * cols + x];
      if (v === 0 || v === SOLID) break;
      n++;
    }
    return n;
  };
  let n = 0;
  let high = 0;
  for (let x = 0; x < cols; x++) n += lying(x);
  for (const x of roomy) high += lying(x);
  return Math.max(n / S.open, roomy.length ? (high / (roomy.length * rows)) * (TARGET / CEILING) : 0);
}

/** Takes the bottom row out from under the bed. */
function drain(S: Sand) {
  const { g, cols } = S;
  const base = (S.rows - 1) * cols;
  for (let x = 0; x < cols; x++) if (g[base + x] !== SOLID) g[base + x] = 0;
}

/** One step: the pour at the top, the slide off the smooth solids, then every grain falls or rests. */
export function stepSand(S: Sand, sig: VisualSignal, live: boolean) {
  const { g, cols, rows, slip, chute, smooth, L, P, ox } = S;
  const half = Math.max(1, (L.b.x1 - L.b.x0) / 2 / P);
  const mid = (L.cover.cx - ox) / P;
  S.stepN++;
  // Sand let go at the top: more under a loud band, and less once the bed is deep.
  const burst = clamp(1 + GUSH * Math.exp(-S.since / 0.16) - HOLD * (1 - Math.exp(-S.since / 0.12)) * Math.exp(-S.since / 0.5), 0.35, 3.2);
  const pour = live ? (0.45 + 0.55 * sig.loudness) * clamp(1.7 - S.fill / TARGET, 0.3, 1.3) * burst : 0;
  const ink = 1 + (Math.floor(S.clock / LAYER_SECS) % 3) * 3;
  for (let x = 0; x < cols; x++) {
    if (g[x] !== 0) continue;
    const b = band(sig.bands, clamp(Math.abs(x + 0.5 - mid) / half, 0, 1) * 23);
    if (rnd(S) < pour * (0.002 + 0.07 * Math.pow(b, 1.6))) g[x] = S.pale > 0 && rnd(S) < 0.6 ? SEAM : ink + Math.floor(rnd(S) * 3);
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let n = 0; n < smooth.length; n++) {
      const i = smooth[pass % 2 ? smooth.length - 1 - n : n];
      const d = slip[i];
      if (g[i] === 0 || g[i + cols] === 0) continue;
      const x = i % cols;
      const nx = x + d;
      if (nx < 0 || nx >= cols || g[i + d] !== 0 || rnd(S) > 0.85) continue;
      // Off the end of the solid a grain is thrown a few cells clear, so the fall is a sheet and not one file.
      const far = g[i + d + cols] !== 0 ? d : d * (1 + Math.floor(rnd(S) * 4));
      const to = x + far >= 0 && x + far < cols && g[i + far] === 0 ? far : d;
      g[i + to] = g[i];
      g[i] = 0;
    }
  }
  const ltr = S.stepN % 2 === 0;
  const loose = S.slump > 0.05 ? 0.6 * S.slump : 0;
  for (let y = rows - 2; y >= 0; y--) {
    for (let k = 0; k < cols; k++) {
      const x = ltr ? k : cols - 1 - k;
      const i = y * cols + x;
      const v = g[i];
      if (v === 0 || v === SOLID) continue;
      const below = i + cols;
      if (g[below] === 0) {
        // A grain in the air drifts a little, so a stream spreads as it falls.
        const j = rnd(S) < 0.1 ? (rnd(S) < 0.5 ? -1 : 1) : 0;
        if (j && x + j >= 0 && x + j < cols && g[below + j] === 0) g[below + j] = v;
        else g[below] = v;
        g[i] = 0;
        continue;
      }
      const a = rnd(S) < 0.5 ? -1 : 1;
      if (x + a >= 0 && x + a < cols && g[below + a] === 0 && g[i + a] === 0) {
        g[below + a] = v;
        g[i] = 0;
        continue;
      }
      if (x - a >= 0 && x - a < cols && g[below - a] === 0 && g[i - a] === 0) {
        g[below - a] = v;
        g[i] = 0;
        continue;
      }
      if (chute[i]) {
        g[i] = 0;
        continue;
      }
      // Loosened by a beat, a grain on the surface steps sideways onto any lower neighbour.
      if (loose && (y === 0 || g[i - cols] === 0) && rnd(S) < loose) {
        const d = rnd(S) < 0.8 ? S.dir : -S.dir;
        if (x + d >= 0 && x + d < cols && g[i + d] === 0) {
          g[i + d] = v;
          g[i] = 0;
        }
      }
    }
  }
  if (S.stepN % 12 === 0) S.fill = depth(S);
}

/** Runs the sand on by `dt`: the beat's settle and slide, the sinking past its depth, and the steps owed. */
export function advance(S: Sand, sig: VisualSignal, dt: number, playing: boolean) {
  const live = playing && sig.drive > 0;
  if (playing) S.clock += dt;
  S.slump *= Math.exp(-dt / 0.22);
  if (live && sig.beat > 0) {
    if (S.fill > TARGET * 0.45) {
      drain(S);
      stepSand(S, sig, true);
      drain(S);
    }
    S.slump = clamp(0.5 + 0.5 * sig.beat, 0.5, 1);
    S.dir = -S.dir;
    S.pale = 0.1;
    S.since = 0;
  }
  S.pale -= dt;
  S.since += dt;
  S.drainT += dt * clamp(1 + 6 * (S.fill / TARGET - 1), 1, 4);
  if (S.fill > TARGET && S.drainT > 0.12) {
    S.drainT = 0;
    drain(S);
  }
  S.acc = Math.min(S.acc + dt * RATE, 6);
  while (S.acc >= 1) {
    S.acc -= 1;
    stepSand(S, sig, playing);
  }
}
