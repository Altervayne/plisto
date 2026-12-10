/*
 * The Music Box's motion: the disc's turn, the lamp's warmth, the governor's spin, the projections the music punches
 * and the factory pattern, the ringing tines and their star wheels. The state outlives a new layout, so the disc
 * keeps turning and the punched turn keeps riding.
 *
 * Every hit, beat and surge input is gated on a nonzero drive. Under Calm and paused only time, the level and the
 * loudness move it: the disc turns at a level-driven rate and the factory pattern plucks softly as it passes.
 */

// -- Local Imports --
import { TAU, clampTo, easeBy, lcg, mix } from "./shapes";

// -- Type Imports --
import type { MusicLayout } from "./layout";
import type { Frame } from "../kit";

/** A projection on the disc: punched by the music, or part of the factory pattern. */
export interface Note {
  // Its angle on the disc and its track.
  p: number;
  track: number;
  // A beat's long staple across the outer tracks.
  big: boolean;
  keep: boolean;
  // How far the disc has turned since it was punched, and its age in seconds.
  trav: number;
  age: number;
  // Its angle from the bridge on the last frame, for the factory pluck.
  prev: number;
}

export interface Tine {
  // Ring amplitude and phase.
  a: number;
  ph: number;
  // Its place along the comb, 0 at the label and 1 at the rim.
  u: number;
  // The star wheel's angle and its target.
  star: number;
  starT: number;
}

export interface MusicMotion {
  rot: number;
  speed: number;
  loud: number;
  fan: number;
  fanSpeed: number;
  boost: number;
  beatEnv: number;
  beatHold: number;
  prevHit: number[];
  since: number[];
  notes: Note[];
  tines: Tine[];
  rnd: () => number;
}

// The punched projections the disc carries at most.
const NOTE_CAP = 700;
// Seeds of the hit jitter and the factory pattern.
const HIT_SEED = 91;
const FACTORY_SEED = 7;
const FACTORY_NOTES = 40;

export function createMusicMotion(): MusicMotion {
  return {
    rot: 0,
    speed: 0.3,
    loud: 0.3,
    fan: 0,
    fanSpeed: 2,
    boost: 0,
    beatEnv: 0,
    beatHold: 0,
    prevHit: [0, 0, 0],
    since: [1, 1, 1],
    notes: [],
    tines: [],
    rnd: lcg(HIT_SEED),
  };
}

/** Fits the comb and the factory pattern to a new layout; punched projections on tracks it still has stay. */
export function relayMotion(S: MusicMotion, L: MusicLayout) {
  const N = L.N;
  S.tines = Array.from({ length: N }, (_, i) => ({ a: 0, ph: 0, u: i / (N - 1), star: 0, starT: 0 }));
  S.notes = S.notes.filter((n) => !n.keep && n.track < N);
  const r = lcg(FACTORY_SEED);
  for (let k = 0; k < FACTORY_NOTES; k++) S.notes.push({ p: r() * TAU, track: Math.floor(r() * N), big: false, keep: true, trav: 0, age: 9, prev: 0 });
}

function pluck(S: MusicMotion, i: number, amp: number) {
  const t = S.tines[clampTo(Math.round(i), 0, S.tines.length - 1)];
  if (amp > t.a) {
    t.a = Math.min(1, amp);
    t.ph = -Math.PI / 2;
  }
  t.starT += TAU / 6;
}

function punch(S: MusicMotion, L: MusicLayout, track: number, big: boolean) {
  S.notes.push({ p: L.A - S.rot, track, big, keep: false, trav: 0, age: 0, prev: 0 });
  if (S.notes.length > NOTE_CAP) S.notes.splice(S.notes.findIndex((q) => !q.keep), 1);
}

const wrap = (a: number) => {
  let v = (a + Math.PI) % TAU;
  if (v < 0) v += TAU;
  return v - Math.PI;
};

/** Steps the box by dt: envelopes, the turn, the punches and plucks, the tines' ring. */
export function stepMusicBox(S: MusicMotion, L: MusicLayout, f: Frame, dt: number) {
  const s = f.sig;
  const live = f.playing && s.drive > 0;

  S.loud += ((f.playing ? s.loudness : 0.25) - S.loud) * easeBy(dt, 0.4);
  const lvl = f.playing ? s.level : 0;
  if (live && s.surge > 0) S.boost = 1;
  S.boost *= Math.exp(-dt / 2.4);
  const want = f.playing ? (0.2 + lvl * 0.32) * (1 + S.boost * 0.35) : 0.07;
  S.speed += (want - S.speed) * easeBy(dt, 0.6);
  S.fanSpeed += ((1.6 + lvl * 13 + S.boost * 46) * (f.playing ? 1 : 0.4) - S.fanSpeed) * easeBy(dt, 0.25);
  const dRot = S.speed * dt;
  S.rot += dRot;
  S.fan += S.fanSpeed * dt;

  // Onsets punch the disc: bass on the outer tracks, highs on the inner ones.
  const N = L.N;
  if (live) {
    const hits = [s.bassHit, s.midHit, s.highHit];
    const third = N / 3;
    const groups = [
      [0, 4, Math.ceil(2 * third), N - 1],
      [5, 14, Math.ceil(third), Math.ceil(2 * third) - 1],
      [15, 23, 0, Math.ceil(third) - 1],
    ];
    for (let g = 0; g < 3; g++) {
      S.since[g] += dt;
      if (hits[g] > 0.15 && S.prevHit[g] <= 0.15 && S.since[g] > 0.09) {
        S.since[g] = 0;
        const [b0, b1, lo, hi] = groups[g];
        let bm = b0;
        for (let b = b0; b <= b1; b++) if (s.bands[b] > s.bands[bm]) bm = b;
        const u = (bm - b0) / (b1 - b0);
        const i = clampTo(Math.round(g === 0 ? hi - u * (hi - lo) : lo + (1 - u) * (hi - lo) + (S.rnd() - 0.5) * 3), lo, hi);
        const amp = clampTo(0.35 + hits[g] * 0.65, 0, 1);
        pluck(S, i, amp);
        punch(S, L, i, false);
        if (hits[g] > 0.7) {
          const j = clampTo(i + (S.rnd() < 0.5 ? -2 : 2), lo, hi);
          pluck(S, j, amp * 0.7);
          punch(S, L, j, false);
        }
      }
      S.prevHit[g] = hits[g];
    }
    if (s.beat > 0) {
      const amp = clampTo(0.6 + s.beat * 0.4, 0, 1);
      for (let k = 0; k < 3; k++) pluck(S, N - 1 - k, amp * (1 - 0.2 * k));
      punch(S, L, N - 2, true);
      S.beatEnv = Math.max(S.beatEnv, 0.4 * Math.min(1, s.beat));
      S.beatHold = 0.15;
    }
    if (S.beatHold > 0) {
      S.beatHold -= dt;
      S.beatEnv = Math.max(S.beatEnv, Math.min(1, s.beatWeight));
    }
  }
  S.beatEnv *= Math.exp(-dt / 0.22);

  // Projections ride one turn; the factory ones pluck softly each time they pass the bridge.
  const soft = live ? 0.08 : 0.26;
  S.notes = S.notes.filter((n) => {
    n.age += dt;
    n.trav += dRot;
    const a = wrap(n.p + S.rot - L.A);
    if (n.keep) {
      if (n.prev < 0 && a >= 0 && a - n.prev < 1) pluck(S, n.track, soft);
      n.prev = a;
      return true;
    }
    return n.trav < TAU - 0.02;
  });
  for (const t of S.tines) {
    t.a *= Math.exp(-dt / mix(0.4, 1.1, t.u));
    t.ph += dt * TAU * mix(19, 7, t.u);
    if (t.a < 0.003) t.a = 0;
    t.star += (t.starT - t.star) * easeBy(dt, 0.05);
  }
}
