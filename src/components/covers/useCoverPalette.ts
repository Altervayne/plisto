// -- Framework Imports --
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// -- IPC Imports --
import { getCoverPalette } from "../../lib/ipc";

// -- Local Imports --
import { autoCoverEpoch, autoCoverResets, subscribeAutoCoverEpoch } from "./library/autoCoverEpoch";

/** A track's dominant cover colours as sRGB triples, or null for no cover / a near-gray cover. */
export type Palette = [number, number, number][];

// The resolved palette per track, kept across mounts so a return to the player paints from memory.
// Invalidated alongside the thumb when a track takes a new cover, so the next read reflects it.
// Each entry remembers the artwork revision it was read at, so a newer revision re-derives it, and the
// automatic cover epoch and resets, so a missing cover that may have landed is read again.
interface Entry {
  rev: number;
  epoch: number;
  resets: number;
  palette: Palette | null;
}
const paletteCache = new Map<number, Entry>();

/**
 * The cached palette for a track at a revision: undefined when absent, read at another revision, read
 * before a reset, or read as none before the latest automatic cover landed.
 */
export function cachedPalette(trackId: number, rev: number): Palette | null | undefined {
  const entry = paletteCache.get(trackId);
  if (!entry || entry.rev !== rev || entry.resets !== autoCoverResets()) return undefined;
  if (entry.palette === null && entry.epoch !== autoCoverEpoch()) return undefined;
  return entry.palette;
}

/** Remembers a track's palette at a revision, replacing an entry read at another one. */
export function rememberPalette(trackId: number, rev: number, palette: Palette | null): void {
  paletteCache.set(trackId, { rev, epoch: autoCoverEpoch(), resets: autoCoverResets(), palette });
}

/** Drops a track's cached palette, so the next read re-derives it after a cover assign. */
export function invalidateTrackPalette(trackId: number): void {
  paletteCache.delete(trackId);
}

/**
 * Loads a track's dominant cover palette, mirroring the cached-cover hook: IPC-only, a shared cache
 * hydrates a known result synchronously on mount, and a stale load from a fast track switch is
 * discarded. Null while the first load is in flight, and null for a track whose cover is missing or
 * near-gray - the aurora reads that as its neutral tint. `rev` re-derives the palette when the art
 * changes under the same id, as a plugin stream's artwork does mid-item. A landed automatic cover
 * re-derives a palette read as none.
 */
export function useCoverPalette(trackId: number, rev = 0): Palette | null {
  const epoch = useSyncExternalStore(subscribeAutoCoverEpoch, autoCoverEpoch);
  const [palette, setPalette] = useState<Palette | null>(() => cachedPalette(trackId, rev) ?? null);
  const requestId = useRef(0);

  useEffect(() => {
    const cached = cachedPalette(trackId, rev);
    if (cached !== undefined) {
      setPalette(cached);
      return;
    }
    const id = ++requestId.current;
    void getCoverPalette(trackId)
      .then((colors) => {
        if (id !== requestId.current) return;
        rememberPalette(trackId, rev, colors);
        setPalette(colors);
      })
      .catch(() => {
        if (id !== requestId.current) return;
        setPalette(null);
      });
  }, [trackId, rev, epoch]);

  return palette;
}
