// -- Framework Imports --
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// -- Local Imports --
import {
  invalidateTrackCover,
  peekTrackCover,
  requestTrackCover,
  subscribeTrackCover,
  trackCoverVersion,
} from "./trackCoverBatch";
import { invalidateTrackPalette } from "./useCoverPalette";

// -- Type Imports --
import type { CoverSize } from "../../types";

/** Drops a track's cached covers, both sizes, so the next read re-resolves them after a cover assign. */
export function invalidateTrackThumb(trackId: number): void {
  invalidateTrackCover(trackId);
  // The aurora's palette derives from the thumb, so it goes stale on the same reassign.
  invalidateTrackPalette(trackId);
}

/**
 * Resolves a track's cover at one size through the shared cache. A miss joins the frame's batched read.
 * A null result (no art) is cached too; a failed read is not, so the next call retries.
 */
export async function loadCachedCover(trackId: number, size: CoverSize): Promise<string | null> {
  return requestTrackCover(trackId, size);
}

/**
 * Loads a track's resolved cover at one size, mirroring the album cover hook: IPC-only, a shared cache
 * hydrates a known resolution synchronously on mount, and a stale load from a fast change is discarded. Reads
 * the default source order (embedded, adjacent, then folder cover), so a track with no art shows the recess.
 * A refresh of the batch reads again in place, as when an automatic cover lands.
 */
export function useCachedCover(trackId: number, size: CoverSize): string | null {
  const version = useSyncExternalStore(subscribeTrackCover, () => trackCoverVersion(trackId));
  const [src, setSrc] = useState<string | null>(() => peekTrackCover(trackId, size) ?? null);
  const requestId = useRef(0);

  useEffect(() => {
    const cached = peekTrackCover(trackId, size);
    if (cached !== undefined) {
      setSrc(cached);
      return;
    }
    const id = ++requestId.current;
    void loadCachedCover(trackId, size)
      .then((resolved) => {
        if (id !== requestId.current) return;
        setSrc(resolved);
      })
      .catch(() => {
        if (id !== requestId.current) return;
        setSrc(null);
      });
  }, [trackId, size, version]);

  return src;
}

/** A track's 128px thumbnail, for the dense checklist, grids, and cover-state tiles. */
export function useTrackThumb(trackId: number): string | null {
  return useCachedCover(trackId, "thumb");
}

/** A track's 512px cover, for surfaces that show the art large enough to expose thumb upscaling. */
export function useTrackDetail(trackId: number): string | null {
  return useCachedCover(trackId, "detail");
}
