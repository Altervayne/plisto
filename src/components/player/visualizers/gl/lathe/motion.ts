/*
 * The lathe's moving parts. The cut history holds the pitch each ring of the disc was cut at, so loud passages stay
 * as wider, greyer bands; the beat kicks the pitch screw and whips the swarf thread, both damped springs; the
 * microscope lamp follows the loudness with a thermal lag.
 *
 * Every beat and curl term is gated on a nonzero drive and on playing, so under Calm the frames follow the loudness
 * alone and a pause holds still. A new track clears the history; a still or the first frame lands on the signal, and
 * a still, having no past, is cut over a seeded made-up one.
 */

// -- Local Imports --
import { beatFollow, followBeat } from "../shared/rings";
import { clamp, ease } from "../shared/lines";
import { seeded } from "../shared/analog";

// -- Type Imports --
import type { BeatFollow } from "../shared/rings";
import type { Frame } from "../kit";

/** Rings of cut history from the rim to the innermost groove. */
export const CUT_BUCKETS = 900;
// The pitch an unrecorded ring reads as.
const UNCUT = 0.3;
// The springs step at most this long.
const STEP = 1 / 60;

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
