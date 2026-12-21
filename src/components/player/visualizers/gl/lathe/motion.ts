/*
 * The lathe's moving parts. The cut history holds the pitch each ring of the disc was cut at, so loud passages stay
 * as wider, greyer bands; the beat kicks the pitch screw and whips the swarf thread, both damped springs; the
 * microscope lamp follows the loudness with a thermal lag. Each group of bands also feeds a short history of the
 * cutter's drive; the grooves leaving the stylus carry it as a wake that slides away along the disc.
 *
 * Every beat and curl term is gated on a nonzero drive and on playing, so under Calm the frames follow the loudness
 * alone and a pause holds still. A new track clears the history; a still or the first frame lands on the signal, and
 * a still, having no past, is cut over a seeded made-up one.
 */

// -- Local Imports --
import { beatFollow, followBeat } from "../shared/rings";
import { clamp, ease } from "../shared/lines";
import { analogBands, seeded } from "../shared/analog";
import { band } from "../shared/lines";

// -- Type Imports --
import type { BeatFollow } from "../shared/rings";
import type { Frame } from "../kit";

/** Rings of cut history from the rim to the innermost groove. */
export const CUT_BUCKETS = 900;
// The pitch an unrecorded ring reads as.
const UNCUT = 0.3;
// The springs step at most this long.
const STEP = 1 / 60;
const TAU_C = Math.PI * 2;

// The cutter's drive history: samples a second, how many it keeps, and the three groups' carrier rates in Hz.
const DRIVE_HZ = 90;
const DRIVE_N = 512;
const CARRIER = [2.6, 5.4, 9.5];
// Weights of the bass, mids and highs in the wake.
const WEIGHT = [1, 0.62, 0.42];
// The speed the disc's surface slides away from the stylus, in px a second at scale 1.
export const WAKE_SPEED = 230;
// The wake's samples, their spacing along the groove in px at scale 1, and the drive's attack and release in s.
export const WAKE_N = 220;
export const WAKE_STEP = 4;
const ATTACK = 0.03;
const RELEASE = 0.16;

export interface LatheMotion {
  cut: Float32Array;
  seen: Uint8Array;
  beat: BeatFollow;
  // The beat envelope this frame, 0..1.4.
  be: number;
  whip: number;
  whipV: number;
  kick: number;
  kickV: number;
  lamp: number;
  // The swarf thread's curl phase, in radians.
  curl: number;
  // The bass, mid and high drive of the cutter, eased like a meter's ballistics, and the three of them as one 0..1.
  drive: [number, number, number];
  cutLevel: number;
  // The drive history, newest sample at `head`, and the groove wake read from it.
  history: Float32Array;
  head: number;
  clock: number;
  acc: number;
  wake: Float32Array;
  wakeAmp: number;
  trackSeq: number;
  seeded: boolean;
}

export const createLatheMotion = (): LatheMotion => ({
  cut: new Float32Array(CUT_BUCKETS),
  seen: new Uint8Array(CUT_BUCKETS),
  beat: beatFollow(),
  be: 0,
  whip: 0,
  whipV: 0,
  kick: 0,
  kickV: 0,
  lamp: 0.4,
  curl: 0,
  drive: [0, 0, 0],
  cutLevel: 0,
  history: new Float32Array(DRIVE_N * 3),
  head: 0,
  clock: 0,
  acc: 0,
  wake: new Float32Array(WAKE_N),
  wakeAmp: 0,
  trackSeq: -1,
  seeded: false,
});

function clear(m: LatheMotion) {
  m.cut.fill(0);
  m.seen.fill(0);
  m.beat = beatFollow();
  m.be = 0;
  m.whip = 0;
  m.whipV = 0;
  m.kick = 0;
  m.kickV = 0;
  m.curl = 0;
  m.drive = [0, 0, 0];
  m.cutLevel = 0;
  m.history.fill(0);
  m.head = 0;
  m.clock = 0;
  m.acc = 0;
  m.wake.fill(0);
  m.wakeAmp = 0;
}

/** The three groups' levels from the bands: the bass, the mids, the highs. */
function groups(b: ArrayLike<number>): [number, number, number] {
  const lo = (band(b, 0) + band(b, 2) + band(b, 4)) / 3;
  const mid = (band(b, 7) + band(b, 10) + band(b, 13)) / 3;
  const hi = (band(b, 16) + band(b, 19) + band(b, 22)) / 3;
  return [lo, mid, clamp(hi * 1.5, 0, 1)];
}

/** Moves the drive toward the bands (toward nothing when paused) with a quick attack and a slower release, and keeps its history. */
function stepDrive(m: LatheMotion, f: Pick<Frame, "sig" | "dt" | "playing">) {
  const g = f.playing ? groups(analogBands(f.sig)) : [0, 0, 0];
  for (let i = 0; i < 3; i++) m.drive[i] += (g[i] - m.drive[i]) * ease(f.dt, g[i] > m.drive[i] ? ATTACK : RELEASE);
  m.cutLevel = clamp((m.drive[0] * WEIGHT[0] + m.drive[1] * WEIGHT[1] + m.drive[2] * WEIGHT[2]) / 1.4, 0, 1);
  m.clock += f.dt;
  m.acc += f.dt;
  const h = 1 / DRIVE_HZ;
  while (m.acc >= h) {
    m.acc -= h;
    m.head = (m.head + 1) % DRIVE_N;
    for (let i = 0; i < 3; i++) m.history[m.head * 3 + i] = m.drive[i];
  }
}

/**
 * Fills the groove wake for scale `s`: the drive of the cutter as it was when the stylus cut the groove now at each
 * sample's distance, riding on a carrier per group. Reads 0 while nothing is live.
 */
export function readWake(m: LatheMotion, s: number, live: boolean) {
  if (!live || m.clock <= 0) {
    m.wake.fill(0);
    m.wakeAmp = 0;
    return;
  }
  const speed = WAKE_SPEED * s;
  let peak = 0;
  for (let i = 0; i < WAKE_N; i++) {
    const age = (i * WAKE_STEP * s) / speed;
    const back = age * DRIVE_HZ;
    const k0 = Math.floor(back);
    const fr = back - k0;
    const t = m.clock - age;
    let w = 0;
    for (let g = 0; g < 3; g++) {
      const a = m.history[((m.head - k0 + DRIVE_N * 2) % DRIVE_N) * 3 + g];
      const b = m.history[((m.head - k0 - 1 + DRIVE_N * 2) % DRIVE_N) * 3 + g];
      w += (a + (b - a) * fr) * WEIGHT[g] * Math.sin(TAU_C * CARRIER[g] * t + g * 2.1);
    }
    m.wake[i] = clamp(w / 1.4, -1, 1);
    peak = Math.max(peak, Math.abs(m.wake[i]));
  }
  m.wakeAmp = peak;
}

/** Steps the springs, the lamp and the beat envelope by the frame's `dt`. */
export function stepLathe(m: LatheMotion, f: Pick<Frame, "sig" | "dt" | "playing" | "still" | "trackSeq">) {
  const { sig, dt } = f;
  const live = sig.drive > 0 && f.playing && !f.still;
  if (m.trackSeq !== f.trackSeq || f.still) {
    m.trackSeq = f.trackSeq;
    clear(m);
  }
  const fresh = f.still || !m.seeded;
  m.seeded = true;
  m.be = live ? followBeat(m.beat, sig, dt) : 0;
  m.lamp = fresh ? sig.loudness : m.lamp + (sig.loudness - m.lamp) * ease(dt, 0.7);
  if (live && sig.beat > 0) {
    m.whipV += sig.beat * 18;
    m.kickV += sig.beat * 40;
  }
  if (live) m.curl += dt * 7;
  if (sig.drive > 0 && !f.still) stepDrive(m, f);
  const n = Math.max(1, Math.ceil(dt / STEP - 1e-9));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    m.whipV += (-m.whip * 120 - m.whipV * 9) * h;
    m.whip += m.whipV * h;
    m.kickV += (-m.kick * 260 - m.kickV * 22) * h;
    m.kick += m.kickV * h;
  }
}

/** The pitch the stylus cuts at now: wider for loud passages and for a beat landing. */
export const cutPitch = (loudness: number, be: number) => clamp(0.2 + 0.65 * loudness + 0.35 * be, 0, 1);

/** Records the pitch on ring `k`; a ring cut twice, after a seek back, keeps the wider pitch. */
export function cutRing(m: LatheMotion, k: number, pitch: number) {
  m.cut[k] = m.seen[k] ? Math.max(m.cut[k], pitch) : pitch;
  m.seen[k] = 1;
}

/** The pitch ring `k` was cut at, or the plain pitch for a ring not yet recorded. */
export const ringPitch = (m: LatheMotion, k: number) => (m.seen[k] ? m.cut[k] : UNCUT);

// Frames of the made-up past per ring, and its passages' lengths in rings.
const SEED_FRAMES = 8;
const PASSAGE = [40, 140];

/**
 * Cuts rings 0..k over a seeded past: passages of steady loudness, mostly loud with a few quiet ones, and beats
 * landing twice a second, cut the way a live frame cuts. The same every time.
 */
export function seedCut(m: LatheMotion, k: number) {
  const r = seeded(0x1a7e);
  const beat = beatFollow();
  const dt = 1 / 30;
  let loud = 0.4;
  let want = 0.4;
  let left = 0;
  let since = 0;
  for (let i = 0; i <= k; i++) {
    if (left-- <= 0) {
      left = PASSAGE[0] + Math.floor(r() * (PASSAGE[1] - PASSAGE[0]));
      want = r() < 0.25 ? 0.25 + 0.2 * r() : 0.7 + 0.25 * r();
    }
    for (let j = 0; j < SEED_FRAMES; j++) {
      loud += (want - loud) * ease(dt, 0.6);
      since += dt;
      const hit = since >= 0.5;
      if (hit) since = 0;
      const w = hit ? loud * (0.4 + 0.6 * r()) : 0;
      const be = followBeat(beat, { beat: hit ? w : 0, beatWeight: w }, dt);
      cutRing(m, i, cutPitch(loud, be));
    }
  }
}
