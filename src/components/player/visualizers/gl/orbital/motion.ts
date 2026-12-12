/*
 * How the orbits move with the song: the beat envelope and the recent beats the kick runs from, the turn rate that
 * loudness and the beat set, each orbit's phase, the far end's slow swing toward the deepest part of the stage, and
 * the tilt that lets the outer orbit clear the top and the seek bar. None of it is light: brightness is the level's.
 */

// -- Local Imports --
import { ORBIT_MINOR, apoapsisAngle, freeRun, setsFor } from "./orbit";
import { TAU, clamp, ease } from "../shared/lines";
import { beatFollow, followBeat, keepBeats, stageBox } from "../shared/rings";

// -- Type Imports --
import type { BeatFollow, BeatMark } from "../shared/rings";
import type { MockStage } from "../shared/mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export type OrbitalSignal = Pick<VisualSignal, "beat" | "beatWeight" | "loudness">;

export interface OrbitalMotion {
  bt: BeatFollow;
  env: number;
  beats: BeatMark[];
  // Each orbit's mean anomaly offset, and the eased turn speed.
  ph: number[];
  spin: number;
  // The far end's angle and the tilt of the orbits, null until laid out.
  apo: number | null;
  tilt: number | null;
}

export function createOrbitalMotion(): OrbitalMotion {
  return { bt: beatFollow(), env: 0, beats: [], ph: [0, 0, 0, 0, 0], spin: 0.5, apo: null, tilt: null };
}

/** Forgets the layout: the far end and the tilt settle again on the next step. */
export function resetOrbitalLayout(m: OrbitalMotion) {
  m.apo = null;
  m.tilt = null;
}

/** An orbit's turn rate against the innermost: Kepler's third law, period to the 3/2 power of the axis. */
export const orbitRate = (ax: number, inner: number) => Math.pow(inner / ax, 1.5);

/** Steps the motion by `dt` at stage time `t`, laying the far end and the tilt out on the first step. */
export function stepOrbital(m: OrbitalMotion, s: OrbitalSignal, st: MockStage, dt: number, t: number) {
  m.env = followBeat(m.bt, s, dt);
  keepBeats(m.beats, s, t);
  const box = stageBox(st);
  const g = st.geo.cover;
  const S = g[2];
  const cx = g[0] + S / 2;
  const cy = g[1] + g[3] / 2;
  const set = setsFor(st);

  const want = apoapsisAngle(st, box, cx, cy);
  m.apo = m.apo == null ? want : m.apo + ((((want - m.apo) % TAU) + TAU * 1.5) % TAU - Math.PI) * ease(dt, 1.2);
  const wp = m.apo + Math.PI;
  // On the open stage the orbits are seen at a tilt, just enough for the outer one to clear the top and the seek
  // bar. Inside the hero column they stay face on and feather off at its sides.
  const lean = st.geo.mask ? 1 : clamp((freeRun(box, cx, cy, wp) - S * 0.03) / (set[set.length - 1][0] * S * ORBIT_MINOR * 1.04), 0.6, 1);
  m.tilt = m.tilt == null ? lean : m.tilt + (lean - m.tilt) * ease(dt, 1.2);

  m.spin += (0.3 + 1.1 * s.loudness - m.spin) * ease(dt, 0.7);
  set.forEach(([ax], i) => {
    m.ph[i] += dt * orbitRate(ax, set[0][0]) * (0.24 * m.spin + 0.9 * m.env);
  });
}
