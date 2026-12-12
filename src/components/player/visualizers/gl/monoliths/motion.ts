/*
 * How the Monoliths move with the song. The front rank eases toward the spectrum, bass beside the cover. On a beat
 * the front rank is copied into the first rank behind, the older ranks shift back one place and the oldest is
 * dropped, and the formation settles back from one rank in front. The front rank also lifts on each recent beat,
 * nearest pills first. None of it is light: brightness is the level's alone.
 */

// -- Local Imports --
import { MAX_PILLS } from "./layout";
import { band, ease } from "../shared/lines";
import { keepBeats } from "../shared/rings";

// -- Type Imports --
import type { BeatMark } from "../shared/rings";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type MonolithsSignal = Pick<VisualSignal, "bands" | "beat">;

/** The ranks kept behind the front one. */
export const RANKS = 6;

export interface MonolithsMotion {
  beats: BeatMark[];
  // The front rank's eased heights, 0..1 of the room, by place from the cover.
  h: Float32Array;
  // The ranks left behind, newest first.
  ranks: Float32Array[];
  // 1 right after a beat, easing to 0 as the formation settles back a rank.
  step: number;
  seeded: boolean;
}

export function createMonolithsMotion(): MonolithsMotion {
  return {
    beats: [],
    h: new Float32Array(MAX_PILLS).fill(0.1),
    ranks: Array.from({ length: RANKS }, (_, q) => new Float32Array(MAX_PILLS).fill(0.3 - 0.03 * q)),
    step: 0,
    seeded: false,
  };
}

/** The height the spectrum asks of the pill `k` places from the cover among `n`. */
export function pillTarget(bands: ArrayLike<number>, k: number, n: number): number {
  return 0.07 + 0.93 * Math.pow(band(bands, (k / (n - 1)) * 23), 1.1) * (1 - (0.22 * k) / n);
}

/** The lift of the pill `k` places from the cover: each recent beat, delayed by its place in the row. */
export function pillLift(list: readonly BeatMark[], t: number, k: number): number {
  let v = 0;
  for (const b of list) {
    const x = t - b.t - k * 0.04;
    if (x > 0 && x < 1.2) v += b.a * (1 - Math.exp(-x / 0.03)) * Math.exp(-x / 0.17);
  }
  return v;
}

/** Steps the motion by `dt` over `n` pills a side. The first step lands on the signal, so a still shows the song. */
export function stepMonoliths(m: MonolithsMotion, s: MonolithsSignal, dt: number, t: number, n: number) {
  keepBeats(m.beats, s, t);
  const k = ease(dt, 0.075);
  for (let i = 0; i < n; i++) {
    const want = pillTarget(s.bands, i, n);
    m.h[i] = m.seeded ? m.h[i] + (want - m.h[i]) * k : want;
  }
  m.seeded = true;
  if (s.beat > 0) {
    const last = m.ranks.pop();
    if (last) {
      last.set(m.h);
      m.ranks.unshift(last);
    }
    m.step = 1;
  }
  m.step *= Math.exp(-dt / 0.09);
}
