/*
 * Reads the lyrics waveform wire from the `lyrics_peaks` command: an f64 LE duration in seconds, a
 * u32 LE count, then count pairs of (i8 min, i8 max). The shape matches the tuner strip's peaks.
 */

/** Signed 8-bit min and max per bucket over the song. */
export interface LinePeaks {
  min: Int8Array;
  max: Int8Array;
  durationMs: number;
}

const HEADER_LEN = 12;

/** Decodes the wire. Null for an empty, truncated or inconsistent buffer (a superseded request is empty). */
export function readPeaks(buf: ArrayBuffer): LinePeaks | null {
  if (buf.byteLength < HEADER_LEN) return null;
  const view = new DataView(buf);
  const durationSecs = view.getFloat64(0, true);
  const count = view.getUint32(8, true);
  if (!Number.isFinite(durationSecs) || durationSecs < 0) return null;
  if (buf.byteLength !== HEADER_LEN + count * 2) return null;
  const pairs = new Int8Array(buf, HEADER_LEN, count * 2);
  const min = new Int8Array(count);
  const max = new Int8Array(count);
  for (let i = 0; i < count; i++) {
    min[i] = pairs[i * 2];
    max[i] = pairs[i * 2 + 1];
  }
  return { min, max, durationMs: durationSecs * 1000 };
}
