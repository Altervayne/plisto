/*
 * Runs the Life field on by one frame: what the beat and the hits drop into it, the generations owed at the pace
 * the loudness sets, and the ease of each dot toward its cell. Generations are counted from `dt`, never the wall
 * clock, so the same frames give the same field.
 */

// -- Local Imports --
import { BLOOM, freeSpot, generation, launch, rnd, stamp } from "./field";
import { clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { Life } from "./field";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

// Seconds a death's mark takes to fade, and the share of the field below which a loud beat drops a seed too.
const TRAIL_TAU = 5;
const THIN = 0.03;

export function advance(S: Life, s: VisualSignal, dt: number, playing: boolean) {
  const { cols, alive, age, vis, ash } = S;
  const live = playing && s.drive > 0;
  S.clock += dt;
  S.midGap -= dt;
  S.highGap -= dt;
  if (live) {
    if (s.beat > 0) {
      launch(S);
      S.beatAt = S.clock;
      S.beatAmp = clamp(0.5 + 0.5 * s.beat, 0.5, 1);
      // A loud passage never plays to an empty field: when few cells are left, the beat drops a seed as well.
      if (S.living < THIN * S.free && s.loudness > 0.5) {
        const at = freeSpot(S, null);
        if (at) stamp(S, BLOOM, at[0], at[1], rnd(S) < 0.5 ? 1 : -1, rnd(S) < 0.5 ? 1 : -1);
      }
    }
    if (s.midHit > 0.45 && S.midGap <= 0) {
      S.midGap = 0.25;
      let top = 5;
      for (let i = 6; i < 15; i++) if (s.bands[i] > s.bands[top]) top = i;
      const at = freeSpot(S, (top - 5) / 9);
      if (at) stamp(S, BLOOM, at[0], at[1], rnd(S) < 0.5 ? 1 : -1, rnd(S) < 0.5 ? 1 : -1);
    }
    if (s.highHit > 0.4 && S.highGap <= 0) {
      S.highGap = 0.12;
      for (let n = 0; n < 3; n++) {
        const at = freeSpot(S, null);
        if (!at) continue;
        const i = at[1] * cols + at[0];
        if (!alive[i]) {
          alive[i] = 1;
          age[i] = 0;
          vis[i] = 0.6;
        }
      }
    }
  }
  // Quiet slows the generations and lets births fail, so the moving shapes starve and the still lifes stay.
  const pace = playing ? 2.2 + 7.5 * s.loudness : 1.1;
  const birth = live ? clamp(0.5 + 0.62 * s.loudness, 0.5, 1) : 1;
  S.acc = Math.min(S.acc + dt * pace, 2);
  while (S.acc >= 1) {
    S.acc -= 1;
    generation(S, birth);
  }
  const kv = ease(dt, 0.1);
  const ka = Math.exp(-dt / TRAIL_TAU);
  for (let i = 0; i < vis.length; i++) {
    vis[i] += (alive[i] - vis[i]) * kv;
    ash[i] *= ka;
  }
}
