/*
 * The roll's moving state. The paper climbs at a fixed tempo while playing; each row that reaches the tracker bar is
 * punched from the bands (a column whose band clears its threshold) and the beat (the sustain slot), with the loudness
 * kept for the printed expression line. The rows live in a ring buffer and ride up with the paper. The keys follow
 * the row at the bar, quick down and slower up; the lamp in the box follows the loudness with a thermal lag.
 *
 * Under Calm the bands are a fixed arch on loudness and the beat reads 0, so the holes run as steady chains and the
 * frames follow the loudness alone. Paused, the paper stops. The first frame and a new track fill the paper on show
 * from the signal, with no sustain slots. A still has no history, so its paper is punched from a fixed seeded passage,
 * the same every time.
 */

// -- Local Imports --
import { COLS } from "./layout";
import { seeded } from "../shared/analog";
import { band, ease } from "../shared/lines";

// -- Type Imports --
import type { Frame } from "../kit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** Rows the ring buffer holds: more than any stage shows. */
export const ROWS = 3000;
// Each row's stride: the note columns, then the sustain slot.
const STRIDE = COLS + 1;

export interface RollMotion {
  // Paper travel in px since the roll started.
  off: number;
  holes: Uint8Array;
  expr: Float32Array;
  lamp: number;
  key: Float32Array;
  trackSeq: number;
  seeded: boolean;
}

export const createRollMotion = (): RollMotion => ({
  off: 0,
  holes: new Uint8Array(ROWS * STRIDE),
  expr: new Float32Array(ROWS),
  lamp: 0.4,
  key: new Float32Array(COLS),
  trackSeq: -1,
  seeded: false,
});

/** Whether column `k` is punched for bands `b`: the higher columns open a little more readily. */
export const punched = (b: ArrayLike<number>, k: number) => band(b, k) > 0.42 - k * 0.006;

/** Row `r`'s slot in the ring buffer. */
export const ringIndex = (r: number) => ((r % ROWS) + ROWS) % ROWS;

/** The index of row `r`'s first column in the ring buffer. */
export const rowBase = (r: number) => ringIndex(r) * STRIDE;

/** Whether row `r` carries the sustain slot. */
export const sustainAt = (m: RollMotion, r: number) => m.holes[rowBase(r) + COLS] === 1;

/** The row at the tracker bar now. */
export const barRow = (m: RollMotion, row: number) => Math.max(0, Math.floor(m.off / row) - 1);

function punch(m: RollMotion, r: number, b: ArrayLike<number>, sig: Pick<VisualSignal, "beat" | "beatWeight" | "loudness">, slot: boolean) {
  const base = rowBase(r);
  for (let k = 0; k < COLS; k++) m.holes[base + k] = punched(b, k) ? 1 : 0;
  m.holes[base + COLS] = slot && (sig.beatWeight > 0.15 || sig.beat > 0) ? 1 : 0;
  m.expr[ringIndex(r)] = sig.loudness;
}

// The seeded passage a still is punched from: its step and its tempo.
const STILL_DT = 1 / 60;
const STILL_BEAT = 0.5;

/**
 * Punches a full paper from a fixed seeded passage: a bass-led beat with accents, chords held over a few beats so the
 * notes run as chains, sparse highs. The keys rest on the row at the bar.
 */
function punchStill(m: RollMotion, speed: number, row: number, shown: number) {
  const r = seeded(53);
  const b = new Float32Array(COLS);
  const held = new Uint8Array(COLS);
  // How often each column holds a note: the lows most, the highs least.
  const busy = (k: number) => (k < 8 ? 0.65 : k < 16 ? 0.55 : 0.45);
  for (let k = 0; k < COLS; k++) held[k] = r() < busy(k) ? 1 : 0;
  const sig = { beat: 0, beatWeight: 0, loudness: 0.6 };
  m.off = 0;
  m.holes.fill(0);
  let since = STILL_BEAT;
  let accent = 0;
  for (let t = 0; m.off < (shown + 2) * row; t += STILL_DT) {
    since += STILL_DT;
    sig.beat = 0;
    if (since >= STILL_BEAT) {
      since -= STILL_BEAT;
      accent = 0.5 + 0.5 * r();
      sig.beat = accent;
      // A chord changes only some of its notes on each beat.
      for (let k = 0; k < COLS; k++) if (r() < 0.25) held[k] = r() < busy(k) ? 1 : 0;
    }
    const env = Math.exp(-since / 0.15);
    sig.beatWeight = since < 0.12 ? accent : 0;
    sig.loudness = 0.55 + 0.15 * Math.sin(t * 0.8) + 0.1 * env;
    for (let k = 0; k < COLS; k++) b[k] = k < 3 ? 0.2 + 0.6 * accent * env : held[k] ? 0.6 : 0.1;
    const prev = m.off;
    m.off += speed * STILL_DT;
    for (let q = Math.floor(prev / row); q < Math.floor(m.off / row); q++) punch(m, q, b, sig, true);
  }
  const base = rowBase(barRow(m, row));
  for (let k = 0; k < COLS; k++) m.key[k] = m.holes[base + k];
}

/**
 * Steps the roll by the frame's `dt`. `speed` is the paper's px per second while playing, `row` a row's height,
 * `shown` the rows the paper shows; `b` the bands from `analogBands`.
 */
export function stepRoll(
  m: RollMotion,
  f: Pick<Frame, "sig" | "dt" | "playing" | "still" | "trackSeq">,
  b: ArrayLike<number>,
  speed: number,
  row: number,
  shown: number,
) {
  const { sig, dt } = f;
  if (f.still) {
    m.seeded = true;
    m.lamp = sig.loudness;
    punchStill(m, speed, row, shown);
    return;
  }
  const fresh = !m.seeded || m.trackSeq !== f.trackSeq;
  m.trackSeq = f.trackSeq;
  m.seeded = true;
  if (fresh) {
    // Paper already wound past the bar, so a fresh roll shows rows from the top down.
    m.off = Math.max(m.off, (shown + 1) * row);
    const now = Math.floor(m.off / row);
    for (let r = Math.max(0, now - shown - 1); r < now; r++) punch(m, r, b, sig, false);
    m.lamp = sig.loudness;
  } else {
    m.lamp += (sig.loudness - m.lamp) * ease(dt, 0.6);
  }
  const prev = m.off;
  if (f.playing) m.off += speed * dt;
  for (let r = Math.floor(prev / row); r < Math.floor(m.off / row); r++) punch(m, r, b, sig, true);

  const base = rowBase(barRow(m, row));
  for (let k = 0; k < COLS; k++) {
    const want = m.holes[base + k];
    if (fresh) m.key[k] = want;
    else m.key[k] += (want - m.key[k]) * ease(dt, want > m.key[k] ? 0.02 : 0.07);
  }
}
