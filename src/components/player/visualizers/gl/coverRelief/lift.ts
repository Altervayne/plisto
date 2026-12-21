/*
 * What the music does to the paper: how far the canyon stands open, how high each sheet stands, and the swell a beat
 * sends out across them after it has rolled up the tile. Pure; nothing here touches the light.
 */

// -- Local Imports --
import { SHEETS } from "./canyon";

export interface Lift {
  open: number;
  bands: Float32Array;
  waves: { age: number; a: number }[];
  // Per sheet, floor side first: its height over the floor in css px, and how far it has slid out from the focus.
  z: Float32Array;
  slide: Float32Array;
}

export interface LiftInput {
  dt: number;
  loudness: number;
  bands: ArrayLike<number>;
  beat: number;
  // The top sheet carries the tile and the words, so it draws back only a little.
  ledge: boolean;
}

// Seconds from the beat until the swell reaches the lowest sheet, and from one sheet to the next.
const REACH = 0.05;
const PER_SHEET = 0.055;
const WAVE_LIFE = REACH + PER_SHEET * SHEETS + 0.5;

export const createLift = (): Lift => ({
  open: 0.3,
  bands: new Float32Array(SHEETS).fill(0.25),
  waves: [],
  z: new Float32Array(SHEETS),
  slide: new Float32Array(SHEETS),
});

/** A swell on a sheet `x` seconds after it arrives: up fast, down slower. */
const swellAt = (x: number) => (x <= 0 ? 0 : (1 - Math.exp(-x / 0.03)) * Math.exp(-x / 0.16));

/** Steps the paper one frame. */
export function stepLift(s: Lift, f: LiftInput) {
  const k = (tau: number) => 1 - Math.exp(-f.dt / tau);
  const wide = Math.min(1, Math.max(0, (f.loudness - 0.2) / 0.65));
  s.open += (wide - s.open) * k(0.5);
  if (f.beat > 0) {
    s.waves.push({ age: 0, a: Math.min(1.3, 0.4 + 0.6 * f.beat) });
    if (s.waves.length > 5) s.waves.shift();
  }
  for (const w of s.waves) w.age += f.dt;
  s.waves = s.waves.filter((w) => w.age < WAVE_LIFE);
  const per = f.bands.length / SHEETS;
  let z = 0;
  for (let i = 0; i < SHEETS; i++) {
    let b = 0;
    const from = Math.floor(i * per);
    const to = Math.max(from + 1, Math.floor((i + 1) * per));
    for (let q = from; q < to; q++) b += f.bands[q] / (to - from);
    s.bands[i] += (b - s.bands[i]) * k(b > s.bands[i] ? 0.06 : 0.3);
    let w = 0;
    for (const v of s.waves) w += v.a * swellAt(v.age - REACH - i * PER_SHEET);
    // The gap under a sheet is its band's; the swell lifts the sheet against the one above and pushes that up with it.
    z += 1.5 + 8 * s.open + 13 * s.bands[i];
    s.z[i] = Math.max(z + 28 * w, i ? s.z[i - 1] + 2 : 0);
    const hold = f.ledge && i === SHEETS - 1 ? 0.3 : 1;
    s.slide[i] = 1 + hold * (s.open * (0.08 + 0.3 * (i / (SHEETS - 1))) + 0.05 * s.bands[i] + 0.055 * w);
  }
}
