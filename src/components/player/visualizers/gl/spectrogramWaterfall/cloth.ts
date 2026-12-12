/*
 * The Spectrogram Waterfall's memory and motion: a ring buffer of band rows pushed at a fixed row rate counted from
 * the frame's dt, never the wall clock, so the same frames always draw the same ribbon. The loudness eases the width
 * of the slow wave; beats are kept for the flicks that run down the cloth. None of it is light.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";
import { beatFollow, followBeat, keepBeats } from "../shared/rings";

// -- Type Imports --
import type { BeatFollow, BeatMark } from "../shared/rings";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type ClothSignal = Pick<VisualSignal, "bands" | "beat" | "beatWeight" | "loudness">;

// Strands a side, rows kept (twelve seconds at the row rate, with room to spare), and rows pushed a second.
export const BANDS = 24;
export const ROWS = 320;
export const ROW_RATE = 24;

export interface Cloth {
  // The history, newest first from `head`: one row of band levels per push.
  rows: Float32Array;
  head: number;
  // The fraction of the next row already elapsed, 0..1.
  acc: number;
  wave: number;
  bt: BeatFollow;
  beats: BeatMark[];
  seeded: boolean;
}

export function createCloth(): Cloth {
  return { rows: new Float32Array(ROWS * BANDS), head: 0, acc: 0, wave: 0.4, bt: beatFollow(), beats: [], seeded: false };
}

function pushRow(m: Cloth, bands: ArrayLike<number>) {
  m.head = (m.head + ROWS - 1) % ROWS;
  for (let i = 0; i < BANDS; i++) m.rows[m.head * BANDS + i] = Math.pow(bands[i], 1.15);
}

/** Fills the whole history with the signal as it stands, so a still shows a ribbon already drawn. */
function seed(m: Cloth, bands: ArrayLike<number>) {
  for (let i = 0; i < ROWS; i++) pushRow(m, bands);
}

/** A band's level a given number of rows ago, between rows. */
export function levelAt(m: Cloth, rows: number, band: number): number {
  const r = clamp(rows, 0, ROWS - 2);
  const i = Math.floor(r);
  const k = r - i;
  const a0 = m.rows[((m.head + i) % ROWS) * BANDS + band];
  const a1 = m.rows[((m.head + i + 1) % ROWS) * BANDS + band];
  return a0 + (a1 - a0) * k;
}

/**
 * Steps the cloth by `dt`: rows are pushed whenever `dt` has summed past a row's length, and the beat follower, the
 * recent beats and the wave width move on. Returns the beat envelope. A still seeds the history on its first step.
 */
export function stepCloth(m: Cloth, s: ClothSignal, t: number, dt: number, still: boolean): number {
  if (!m.seeded) {
    m.seeded = true;
    if (still) seed(m, s.bands);
  }
  m.acc += dt * ROW_RATE;
  const n = Math.min(Math.floor(m.acc), ROWS);
  m.acc -= Math.floor(m.acc);
  for (let i = 0; i < n; i++) pushRow(m, s.bands);
  m.wave += (0.35 + 0.9 * s.loudness - m.wave) * ease(dt, 0.8);
  keepBeats(m.beats, s, t);
  return followBeat(m.bt, s, dt);
}
