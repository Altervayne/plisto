/*
 * The tuner's waveform for one track, read on demand from the `lyrics_peaks` command. Decoded peaks live
 * in a module-level cache of the last two files, keyed by id, mtime and size so a file rewritten in place
 * reads again. Only a decoded result is cached: a failed read, or an empty body from a superseded call,
 * shows as "none" for this request and is asked again next time. A resolve that is no longer the hook's
 * latest request is dropped, even when it carries full bytes.
 */

// -- Framework Imports --
import { useEffect, useMemo, useState } from "react";

// -- Utils Imports --
import { lyricsPeaks } from "../../../../lib/ipc";
import { readPeaks } from "../../../../lib/lyrics/peaksWire";

// -- Type Imports --
import type { LinePeaks } from "../../../../lib/lyrics/peaksWire";

/** The waveform as the strip draws it: still reading, unreadable, or ready. */
export type LinePeaksState = { status: "loading" } | { status: "none" } | { status: "ready"; peaks: LinePeaks };

const CACHE_SIZE = 2;
const cache = new Map<string, LinePeaks>();

const LOADING: LinePeaksState = { status: "loading" };
const NONE: LinePeaksState = { status: "none" };

// Re-inserting moves a key to the newest end of the map's order, so the first key is the oldest.
function remember(key: string, peaks: LinePeaks): void {
  cache.delete(key);
  cache.set(key, peaks);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
}

/**
 * The waveform of `trackId` at `mtime` and `size`, fetched only while `wanted` (an unfolded tuner in
 * Timing mode). A cached file is ready at once; a null track reads as none.
 */
export function useLinePeaks(trackId: number | null, mtime: number, size: number, wanted: boolean): LinePeaksState {
  const key = trackId == null ? null : `${trackId}:${mtime}:${size}`;
  const [failed, setFailed] = useState<string | null>(null);
  // The cache is outside React: a decode that lands bumps this to show it.
  const [, setLanded] = useState(0);

  useEffect(() => {
    if (!wanted || key == null || trackId == null) return;
    const hit = cache.get(key);
    if (hit) {
      remember(key, hit);
      return;
    }
    // Each run is one request; its cleanup marks it superseded.
    let latest = true;
    lyricsPeaks(trackId).then(
      (buf) => {
        if (!latest) return;
        const peaks = readPeaks(buf);
        if (peaks) {
          remember(key, peaks);
          setLanded((n) => n + 1);
        } else setFailed(key);
      },
      () => {
        if (latest) setFailed(key);
      },
    );
    return () => {
      latest = false;
      setFailed(null);
    };
  }, [key, trackId, wanted]);

  const peaks = key == null ? undefined : cache.get(key);
  // One object per decoded file, so the strip repaints when the peaks change and not on every render.
  const ready = useMemo<LinePeaksState | null>(() => (peaks ? { status: "ready", peaks } : null), [peaks]);
  if (key == null) return NONE;
  return ready ?? (failed === key ? NONE : LOADING);
}
