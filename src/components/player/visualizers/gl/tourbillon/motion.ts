/*
 * The Tourbillon's motion: the deadbeat cage on its spring, the balance and its lock to the beat, the escape wheel
 * and fork, the train wheels, the second cage a surge runs, and the studio light's sweep. The state outlives a new
 * layout, so the movement keeps running.
 *
 * Every beat, hit and surge input is gated on a nonzero drive. Under Calm the cage crawls at a level-driven rate,
 * the balance swings at its idle period, and only the loudness moves the light band.
 */

// -- Local Imports --
import { TAU, clampTo, easeBy, smoothTo1 } from "./shapes";

// -- Type Imports --
import type { Frame } from "../kit";

export interface TourbillonMotion {
  cage: number;
  cageT: number;
  cageV: number;
  spd: number;
  // The balance's half-period and its target; the phase advances pi per swing.
  phase: number;
  T: number;
  Tt: number;
  bal: number;
  balAmp: number;
  escA: number;
  escT: number;
  fork: number;
  beatAge: number;
  beatAmp: number;
  sinceBeat: number;
  twin: number;
  twinA: number;
  sweep: number;
  // The train wheels: barrel, first and second wheel.
  w0: number;
  w1: number;
  w2: number;
}

/** What a frame reads from the motion beside its state. */
export interface MotionFrame {
  live: boolean;
  // The light angle the brushed metal follows.
  la: number;
  shiver: number;
  twinK: number;
  beatEnv: number;
  // The light band's place along the stage diagonal and its strength.
  pos: number;
  inten: number;
}

export function createTourbillonMotion(): TourbillonMotion {
  return {
    cage: 0,
    cageT: 0,
    cageV: 0,
    spd: 0.05,
    phase: 0,
    T: 1.5,
    Tt: 0.5,
    bal: 0,
    balAmp: 1,
    escA: 0,
    escT: 0,
    fork: 0,
    beatAge: 9,
    beatAmp: 0,
    sinceBeat: 9,
    twin: 0,
    twinA: 0,
    sweep: 0.4,
    w0: 0,
    w1: 0,
    w2: 0,
  };
}

// One division of the minute track.
const DIV = TAU / 60;
// Seconds the second cage runs after a surge.
const TWIN_RUN = 7.5;

/** Steps the movement by dt and returns the frame's light and envelopes. */
export function stepTourbillon(S: TourbillonMotion, f: Frame, dt: number): MotionFrame {
  const s = f.sig;
  const drive = s.drive;
  const live = f.playing && drive > 0;
  const lvl = s.level;
  const loud = s.loudness;

  // Cage speed from the level; idle when calm or paused.
  const target = !f.playing ? 0.04 : 0.07 + (drive > 0 ? 0.8 * Math.pow(lvl, 1.6) * Math.min(drive, 1.3) : 0.04 * lvl);
  S.spd += (target - S.spd) * easeBy(dt, 0.6);
  // Deadbeat: with music the cage only moves on a beat, one minute-track division at a time; otherwise it crawls.
  if (live && s.beat > 0) S.cageT = (Math.floor(S.cageT / DIV + 0.02) + 1) * DIV;
  else if (!live || S.sinceBeat > 2.5) S.cageT += S.spd * 0.6 * dt;
  for (let i = 0; i < 4; i++) {
    const q = dt / 4;
    S.cageV += (900 * (S.cageT - S.cage) - 34 * S.cageV) * q;
    S.cage += S.cageV * q;
  }
  S.w2 -= S.spd * 2.2 * dt;
  S.w1 += S.spd * 0.9 * dt;
  S.w0 -= S.spd * 0.22 * dt;

  // Beat: the balance locks one swing per beat and the cage shivers once.
  S.beatAge += dt;
  S.sinceBeat += dt;
  if (live && s.beat > 0) {
    if (S.sinceBeat > 0.28 && S.sinceBeat < 1.3) S.Tt = S.sinceBeat;
    S.sinceBeat = 0;
    S.beatAge = 0;
    S.beatAmp = clampTo(Math.max(s.beat * 0.6, s.beatWeight), 0.3, 1.4);
    const near = Math.round(S.phase / Math.PI) * Math.PI;
    S.phase += (near - S.phase) * 0.7;
  } else if (live && S.beatAge < 0.15) {
    S.beatAmp = Math.max(S.beatAmp, Math.min(1.4, s.beatWeight));
  }
  const Tt = !live ? 1.5 : S.sinceBeat > 2.5 ? 0.6 : S.Tt;
  S.T += (Tt - S.T) * easeBy(dt, 0.3);
  const k0 = Math.floor(S.phase / Math.PI);
  S.phase += (Math.PI / S.T) * dt;
  if (Math.floor(S.phase / Math.PI) !== k0) S.escT += TAU / 15;
  const beatEnv = live && S.beatAge < 1.2 ? S.beatAmp * Math.exp(-S.beatAge / 0.22) : 0;
  const shiver = live && S.beatAge < 0.6 ? 0.045 * S.beatAmp * Math.exp(-S.beatAge / 0.09) * Math.sin(S.beatAge * 52) : 0;
  S.balAmp += ((live ? 1.6 : 1.0) - S.balAmp) * easeBy(dt, 0.5);
  S.bal = (S.balAmp + 0.35 * beatEnv) * Math.sin(S.phase);
  S.escA += (S.escT - S.escA) * easeBy(dt, 0.03);
  S.fork += ((Math.sin(S.phase) > 0 ? 0.2 : -0.2) - S.fork) * easeBy(dt, 0.025);

  // Surge: the second cage runs for a few seconds.
  if (live && s.surge > 0.25 && S.twin <= 0) S.twin = TWIN_RUN;
  S.twin = Math.max(0, S.twin - dt);
  const twinK = S.twin > 0 ? smoothTo1((TWIN_RUN - S.twin) / 0.5) * smoothTo1(S.twin / 1.5) : 0;
  S.twinA -= (S.spd * 2.4 + 0.5) * dt;

  // Studio light: the band crosses the plate and turns the brushed reflections.
  S.sweep += dt * (0.2 + 0.2 * loud);
  const pos = 0.5 + 0.8 * Math.sin(S.sweep);
  const la = -0.9 + 1.0 * Math.sin(S.sweep);
  const inten = (0.05 + 0.42 * loud) * (f.light ? 0.5 : 1);
  return { live, la, shiver, twinK, beatEnv, pos, inten };
}
