/*
 * The film behind Slit-scan: a strip that runs past a slit standing on the cover. Each row of the strip is one
 * exposure and remembers which line of the cover the slit was on, so distance along the film is time. Rows are laid
 * per unit of film, not per frame: a slow film packs the slit's travel close, a fast one stretches it out.
 *
 * The rows live in a ring the shader reads by distance from the slit. Film length is counted in strip units, the
 * same unit the shader lays out from the tile to the stage edge.
 */

// -- Local Imports --
import { band, clamp, ease } from "../shared/lines";
import { rng } from "../shared/paint";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** Rows in the ring, and rows to one unit of film. */
export const ROWS = 4096;
export const PER_UNIT = 2048;
/** Floats a row holds: slit, shot, light, film since the cut, then density, slip and two spare. */
export const ROW_FLOATS = 8;
/** The lanes across the film that the bands bend, bass first. */
export const BENDS = 16;

/** The strip units a second of film at full loudness, and at silence. */
export const FAST = 0.5;
export const SLOW = 0.09;

export interface Film {
  // Rows written since the start; the newest is `count - 1`.
  count: number;
  // Film run since the last row, in rows, 0..1.
  part: number;
  rows: Float32Array;
  bend: Float32Array;
  loud: number;
  level: number;
  // A beat's lurch, 0..1, spent as extra speed.
  lurch: number;
  // The slit's unfolded travel in covers, and the clock of its slow and quick passes.
  slit: number;
  clock: number;
  shot: number;
  since: number;
  slip: number;
  bands: Float32Array;
  phase: Float32Array;
  rand: () => number;
  worth: ArrayLike<number>;
}

type FilmSignal = Pick<VisualSignal, "bands" | "level" | "loudness" | "beat" | "beatWeight" | "drive">;

/** The slit's place on the cover, 0..1, from its unfolded travel: it turns back at each edge. */
export function slitAt(travel: number): number {
  const m = ((travel % 2) + 2) % 2;
  return m > 1 ? 2 - m : m;
}

/** How fast the slit crosses the cover, in covers a second: mostly a crawl, with a quick pass now and then. */
export function slitRate(clock: number, loud: number): number {
  const pass = clamp((Math.sin(clock * 0.9) - 0.55) / 0.35, 0, 1);
  return 0.03 + 0.05 * loud + 0.3 * pass * pass * (3 - 2 * pass);
}

/**
 * How much each of `n` lines of a cover is worth an exposure, summing to 1: lines with light, colour and contrast
 * across them count, flat dark ones hardly do. `axis` 0 reads columns and 1 rows, from n x n RGBA bytes.
 */
export function lineWorth(rgba: ArrayLike<number>, n: number, axis: 0 | 1, lines = 64): Float32Array {
  const out = new Float32Array(lines);
  let sum = 0;
  for (let l = 0; l < lines; l++) {
    const at = Math.min(n - 1, Math.floor(((l + 0.5) * n) / lines));
    let mean = 0;
    let sq = 0;
    let hue = 0;
    const count = 64;
    for (let i = 0; i < count; i++) {
      const j = Math.floor(((i + 0.5) * n) / count);
      const p = (axis ? at * n + j : j * n + at) * 4;
      const y = (rgba[p] + rgba[p + 1] + rgba[p + 2]) / 765;
      mean += y;
      sq += y * y;
      hue += (Math.max(rgba[p], rgba[p + 1], rgba[p + 2]) - Math.min(rgba[p], rgba[p + 1], rgba[p + 2])) / 255;
    }
    mean /= count;
    const spread = Math.sqrt(Math.max(0, sq / count - mean * mean));
    out[l] = 0.002 + (spread * (0.25 + mean) * (0.4 + hue / count)) ** 1.5;
    sum += out[l];
  }
  for (let l = 0; l < lines; l++) out[l] /= sum;
  return out;
}

/** The line, 0..1, that `r` in 0..1 falls on when lines are drawn by worth, skipping those near `from`. */
export function pickLine(worth: ArrayLike<number>, from: number, r: number): number {
  const n = worth.length;
  const w = (i: number) => (Math.abs((i + 0.5) / n - from) < 0.1 ? 0 : worth[i]);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += w(i);
  let left = r * sum;
  for (let i = 0; i < n; i++) {
    left -= w(i);
    if (left <= 0 && w(i) > 0) return (i + 0.5) / n;
  }
  return 1 - from;
}

/** Cuts the film: the slit steps to another line and the next rows are a new shot. */
function cut(f: Film, size: number) {
  f.shot = (f.shot + 1) % 1024;
  f.since = 0;
  f.slit = pickLine(f.worth, slitAt(f.slit), f.rand()) + (f.rand() < 0.5 ? 0 : 1);
  if (f.slit > 1) f.slit = 3 - f.slit;
  f.slip = (f.rand() - 0.5) * 0.1 * size;
}

/** Runs the film on by `dt` seconds at `speed` units a second, writing every row that passes the slit. */
function run(f: Film, speed: number, dt: number) {
  const rows = speed * dt * PER_UNIT;
  if (rows <= 0) return;
  const per = dt / rows;
  const rate = slitRate(f.clock, f.loud);
  f.part += rows;
  while (f.part >= 1) {
    f.part -= 1;
    f.slit += rate * per;
    f.clock += per;
    f.since += 1 / PER_UNIT;
    const at = f.count % ROWS;
    const k = at * ROW_FLOATS;
    f.rows[k] = slitAt(f.slit);
    f.rows[k + 1] = f.shot;
    f.rows[k + 2] = 0.5 + 0.5 * f.level;
    f.rows[k + 3] = f.since;
    f.rows[k + 4] = 0.42 + 0.62 * f.loud;
    f.rows[k + 5] = f.slip;
    for (let i = 0; i < BENDS; i++) {
      const u = i / (BENDS - 1);
      const b = f.bands[i];
      // Low lanes swing wide and slow, high lanes narrow and quick.
      f.phase[i] += per * (2.2 + 7 * u) * (0.4 + b);
      f.bend[at * BENDS + i] = b * b * (1 - 0.6 * u) * Math.sin(f.phase[i]);
    }
    f.count++;
  }
}

/** A film already exposed over its whole length, so the first frame and a still have a past. */
export function createFilm(worth: ArrayLike<number>, seed = 5): Film {
  const rand = rng(seed);
  const f: Film = {
    count: 0,
    part: 0,
    rows: new Float32Array(ROWS * ROW_FLOATS),
    bend: new Float32Array(ROWS * BENDS),
    loud: 0.35,
    level: 0.4,
    lurch: 0,
    slit: 0.2,
    clock: 0,
    shot: 0,
    since: 0,
    slip: 0,
    bands: new Float32Array(BENDS).fill(0.4),
    phase: Float32Array.from({ length: BENDS }, (_, i) => i * 0.55),
    rand,
    worth,
  };
  while (f.count < ROWS) {
    cut(f, 0.6);
    run(f, 0.25, 0.5 + 0.5 * rand());
  }
  return f;
}

/** Advances the film by one frame. Paused it stops where it is; a beat cuts the shot and jerks the film on. */
export function stepFilm(f: Film, sig: FilmSignal, playing: boolean, dt: number) {
  if (!playing) return;
  f.loud += (sig.loudness - f.loud) * ease(dt, 0.5);
  f.level += (sig.level - f.level) * ease(dt, 0.4);
  const on = sig.drive > 0;
  for (let i = 0; i < BENDS; i++) {
    const b = on ? band(sig.bands, (i / (BENDS - 1)) * 23) : 0;
    f.bands[i] += (b - f.bands[i]) * ease(dt, b > f.bands[i] ? 0.06 : 0.3);
  }
  if (on && sig.beat > 0) {
    const size = clamp(0.3 + 0.5 * sig.beat + 0.4 * sig.beatWeight, 0, 1.3);
    cut(f, size);
    f.lurch = Math.max(f.lurch, size);
  }
  f.lurch *= Math.exp(-dt / 0.16);
  const pace = clamp((f.loud - 0.15) / 0.75, 0, 1);
  run(f, SLOW + (FAST - SLOW) * pace + 0.55 * f.lurch, dt);
}
