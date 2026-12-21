/*
 * What the music does to the network round the tile. Values travel in waves, one column of the cover each, and the
 * envelopes here say how far the waves have come, how much of each wave is carried, how wide each lane runs and
 * which columns of comparators are firing. Nothing enters while the gain is 0, so under Calm and while paused the
 * waves stand still.
 */

// -- Local Imports --
import { cyberGain } from "../cyber";
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { PixelSort } from "./sort";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** A front of comparators firing, as long as the write head takes to cross the tile. */
export interface Fire {
  age: number;
  dir: number;
  amp: number;
}

export interface NetFlow {
  // The distance the waves have travelled, in stage widths.
  dist: number;
  // The share of the values carried, 0..1, and how far a flood closes the gaps between them.
  fill: number;
  flood: number;
  // The push a beat gives the whole stream, decaying.
  push: number;
  fires: Fire[];
  headed: boolean;
}

/** The time a front takes across its zone, in s: the write head's own crossing. */
export const FIRE_CROSS = 0.32;
/** How long a fired comparator stays lit, in s. */
export const FIRE_HOLD = 0.17;

const REST_FILL = 0.2;

export const createFlow = (): NetFlow => ({ dist: 0.37, fill: REST_FILL, flood: 0, push: 0, fires: [], headed: false });

/** Steps the flow by one frame, after the tile's sort has stepped: its write head is what fires the comparators. */
export function stepFlow(f: NetFlow, s: PixelSort, sig: VisualSignal, playing: boolean, level: number, dt: number) {
  const gain = cyberGain(sig, playing);
  const headed = s.head >= 0;
  if (gain > 0 && headed && !f.headed) {
    f.fires.push({ age: 0, dir: s.dir, amp: Math.min(1, 0.45 + 0.55 * s.headAmp) * (0.5 + 0.5 * level) });
    if (f.fires.length > 2) f.fires.shift();
    f.push = Math.min(1.2, s.headAmp) * (0.3 + 0.7 * level);
  }
  f.headed = headed;
  for (const q of f.fires) q.age += dt;
  while (f.fires.length && f.fires[0].age > FIRE_CROSS + FIRE_HOLD * 4) f.fires.shift();

  const want = gain > 0 ? clamp((REST_FILL + 1.05 * level) * (1 - 0.96 * s.cut), 0, 1) : REST_FILL;
  f.fill += (Math.max(want, s.surge) - f.fill) * ease(dt, want < f.fill ? 0.22 : 0.3);
  f.flood += (s.surge - f.flood) * ease(dt, 0.08);
  // Slow enough that fewer than three waves a second pass any point, at the fastest beats: more would flicker.
  if (gain > 0) f.dist += dt * (0.045 + 0.13 * level + 0.05 * s.surge + 0.45 * f.push);
  f.push *= Math.exp(-dt / 0.16);
}

/** How much of its full run a value shows: values join one by one as the fill rises, each growing from its head. */
export function shown(fill: number, order: number): number {
  const u = clamp((fill - order * 0.86) / 0.14, 0, 1);
  return u * u * (3 - 2 * u);
}

/** The light left on a comparator at `u` along its zone, 0..1 left to right. */
export function fired(q: Fire, u: number): number {
  const since = q.age - (q.dir > 0 ? u : 1 - u) * FIRE_CROSS;
  return since < 0 ? 0 : q.amp * Math.exp(-since / FIRE_HOLD);
}
