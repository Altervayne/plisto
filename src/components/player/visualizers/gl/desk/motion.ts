/*
 * The desk's moving parts. Each strip's motorised fader rides its band eased like automation, its LED ladder climbs
 * with the band and holds the peak, and a grease-pencil tick follows where the fader has sat over the song. The
 * master's ladders read the loudness and kick on the beat; the lowest channel's signal lamp catches bass hits; the
 * desk lamp follows the loudness with a thermal lag.
 *
 * The bands come from `analogBands`, and the beat and hits read 0 under Calm, so Calm frames follow the loudness
 * alone. Paused, the faders park low. A new track clears the history; a still or the first frame lands on the signal.
 */

// -- Local Imports --
import { beatFollow, followBeat } from "../shared/rings";
import { band, clamp, ease } from "../shared/lines";

// -- Type Imports --
import type { BeatFollow } from "../shared/rings";
import type { Frame } from "../kit";

// The fader's seat when paused, and the tick's seat before the song has a history.
const PARK = 0.3;
const SEAT = 0.45;

export interface DeskMotion {
  // Per strip, then the master last: ladder level, peak hold, fader, the fader's long-run seat.
  lev: Float32Array;
  pk: Float32Array;
  fad: Float32Array;
  avg: Float32Array;
  // The lowest channel's signal lamp.
  kick: number;
  lamp: number;
  beat: BeatFollow;
  trackSeq: number;
  seeded: boolean;
}

export function createDeskMotion(strips: number): DeskMotion {
  const n = strips + 1;
  return {
    lev: new Float32Array(n),
    pk: new Float32Array(n),
    fad: new Float32Array(n),
    avg: new Float32Array(n).fill(SEAT),
    kick: 0,
    lamp: 0.4,
    beat: beatFollow(),
    trackSeq: -1,
    seeded: false,
  };
}

/** Steps the desk by the frame's `dt`; `bis` holds each strip's band, `b` the bands from `analogBands`. */
export function stepDesk(
  m: DeskMotion,
  f: Pick<Frame, "sig" | "dt" | "playing" | "still" | "trackSeq">,
  b: ArrayLike<number>,
  bis: readonly number[],
) {
  const { sig, dt } = f;
  if (m.trackSeq !== f.trackSeq) {
    m.trackSeq = f.trackSeq;
    m.pk.fill(0);
    m.avg.fill(SEAT);
    m.kick = 0;
    m.beat = beatFollow();
  }
  const fresh = f.still || !m.seeded;
  m.seeded = true;
  if (f.still) {
    m.beat = beatFollow();
    m.avg.fill(SEAT);
  }
  const be = f.still ? 0 : followBeat(m.beat, sig, dt);
  m.lamp = fresh ? sig.loudness : m.lamp + (sig.loudness - m.lamp) * ease(dt, 0.7);
  const hit = sig.drive > 0 && f.playing && !f.still ? sig.bassHit : 0;
  m.kick = f.still ? 0 : Math.max(m.kick - dt * 5, hit);

  const n = bis.length;
  for (let i = 0; i <= n; i++) {
    const master = i === n;
    const v = master ? clamp(sig.loudness * 0.8 + be * 0.25, 0, 1) : clamp(band(b, bis[i]) * 1.15, 0, 1);
    const want = f.playing ? (master ? 0.72 : 0.22 + 0.62 * v) : PARK;
    m.lev[i] = v;
    if (fresh) {
      m.pk[i] = v;
      m.fad[i] = want;
      continue;
    }
    m.pk[i] = Math.max(v, m.pk[i] - dt * 0.5);
    m.fad[i] += (want - m.fad[i]) * ease(dt, 0.22);
    m.avg[i] += (m.fad[i] - m.avg[i]) * ease(dt, 12);
  }
}
