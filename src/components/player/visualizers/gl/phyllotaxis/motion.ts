/*
 * The growth of the seed head: how many seeds have been born, which of them were born on a beat, the swell and twist a
 * beat gives the whole head, the waves it sends to the rim, the slow wind of the arms, and the band levels that set
 * each ring's width. Brightness is not touched here; the beat and the bands only move and size the seeds.
 */

// -- Local Imports --
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** Seeds whose beat mark is remembered; an older seed's mark wraps over a newer one. */
export const CAP = 8192;
export const RINGS = 24;

// The longest frame the head steps over in one go.
const MAX_DT = 0.25;

/** A size wave a beat sends from the centre to the rim. */
export interface Wave {
  age: number;
  k: number;
}

export interface Growth {
  // The count of seeds born so far, and the last whole seed that got its mark.
  head: number;
  lastBorn: number;
  // The beat waiting to be carried by the next seed born.
  pending: number;
  // The swell and twist of a beat, and where it is headed.
  pulse: number;
  pulseTo: number;
  twist: number;
  wind: number;
  // Seeds born a second.
  rate: number;
  waves: Wave[];
  // Per born seed, the size it keeps all the way to the rim.
  mark: Float32Array;
  // Per ring: the eased band, the ring's width, and the width of every ring inside it.
  bandE: Float32Array;
  width: Float32Array;
  cum: Float32Array;
}

export function createGrowth(): Growth {
  return {
    head: 3000,
    lastBorn: 3000,
    pending: 0,
    pulse: 0,
    pulseTo: 0,
    twist: 0,
    wind: 0,
    rate: 4,
    waves: [],
    mark: new Float32Array(CAP),
    bandE: new Float32Array(RINGS).fill(0.3),
    width: new Float32Array(RINGS),
    cum: new Float32Array(RINGS + 1),
  };
}

/** Steps the head by `elapsed`: births, the beat's swell, waves and twist, the wind, and the rings' widths. */
export function stepGrowth(G: Growth, s: VisualSignal, live: boolean, playing: boolean, elapsed: number) {
  const dt = Math.min(elapsed, MAX_DT);
  G.rate += ((playing ? 6 + 12 * s.loudness : 1.2) - G.rate) * ease(dt, 2);
  G.head += G.rate * dt;
  if (live && s.beat > 0) {
    G.pending = clamp(0.5 + 0.5 * s.beat, 0.4, 1);
    G.pulseTo = clamp(0.5 + 0.5 * s.beat, 0.4, 1.2);
    G.waves.unshift({ age: 0, k: clamp(0.5 + 0.5 * s.beat, 0.4, 1.2) });
    if (G.waves.length > 4) G.waves.pop();
  }
  // The seed born after a beat carries it.
  while (G.lastBorn < Math.floor(G.head)) {
    G.lastBorn++;
    G.mark[G.lastBorn % CAP] = G.pending;
    G.pending = 0;
  }
  if (live) G.pulseTo = Math.max(G.pulseTo, s.beatWeight > 0 ? clamp(0.5 + 0.6 * s.beatWeight, 0, 1.3) * (G.pulseTo > 0.05 ? 1 : 0) : 0);
  // Up in 40 ms, down in a quarter second.
  G.pulse += (G.pulseTo - G.pulse) * ease(dt, G.pulseTo > G.pulse ? 0.04 : 0.24);
  if (G.pulse > G.pulseTo * 0.9) G.pulseTo = 0;
  for (const w of G.waves) w.age += dt;
  G.waves = G.waves.filter((w) => w.age < 2.6);
  // Slow enough that the rim never moves more than a seed's width in a frame.
  G.wind += (clamp((s.bass - s.high) * 1.6 - 0.1, -1, 1) * 0.0026 - G.wind) * ease(dt, 4.5);
  G.twist += s.drive > 0 && playing ? dt * 0.02 : dt * 0.008;
  let sum = 0;
  for (let b = 0; b < RINGS; b++) {
    G.bandE[b] += (s.bands[b] - G.bandE[b]) * ease(dt, 0.1);
    G.width[b] = 0.5 + 0.95 * G.bandE[b];
    G.cum[b] = sum;
    sum += G.width[b];
  }
  G.cum[RINGS] = sum;
}
