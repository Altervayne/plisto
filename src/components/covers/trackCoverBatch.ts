/*
 * The track cover loader behind useTrackThumb: coalesces every request made in one frame into a single
 * batched IPC per size, owns the resolved-src cache, and drops a track's entries on invalidation. A
 * response that lands after its track was invalidated is handed back but never cached. A failed call
 * rejects its waiters and caches nothing, so the next ask retries.
 */

// -- Library Imports --
import { convertFileSrc } from "@tauri-apps/api/core";

// -- IPC Imports --
import { trackCovers } from "../../lib/ipc";

// -- Type Imports --
import type { CoverSize } from "../../types";

const SIZES: CoverSize[] = ["thumb", "grid", "detail"];

interface Waiter {
  resolve: (src: string | null) => void;
  reject: (error: unknown) => void;
}

// The resolved src per track and size; null (no art) is stored too, so a coverless track is asked once.
const srcCache = new Map<string, string | null>();
// Requests asked for but not yet sent, then sent but not yet answered, so a repeat ask shares one fetch.
const queued = new Map<string, Waiter>();
const inFlight = new Map<string, Promise<string | null>>();
const versions = new Map<number, number>();
let flushScheduled = false;

const keyOf = (trackId: number, size: CoverSize) => `${size}:${trackId}`;

/** Wraps a cache path for the webview, degrading to the raw path outside the desktop shell. */
function toSrc(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

/** The cached src for a track at a size (null for no art), or undefined when it has not resolved yet. */
export function peekTrackCover(trackId: number, size: CoverSize): string | null | undefined {
  return srcCache.get(keyOf(trackId, size));
}

/** Drops a track's cached covers at every size; an answer still in flight for it is not cached. */
export function invalidateTrackCover(trackId: number): void {
  for (const size of SIZES) {
    const key = keyOf(trackId, size);
    srcCache.delete(key);
    // A request not sent yet stays shared: it reads fresh data when the frame flushes.
    if (!queued.has(key)) inFlight.delete(key);
  }
  versions.set(trackId, (versions.get(trackId) ?? 0) + 1);
}

/**
 * Resolves a track's cover src at `size`. A cached answer returns at once; otherwise the request joins
 * the frame's batch. Resolves null for no art; rejects when the read fails.
 */
export function requestTrackCover(trackId: number, size: CoverSize): Promise<string | null> {
  const key = keyOf(trackId, size);
  const cached = srcCache.get(key);
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const promise = new Promise<string | null>((resolve, reject) => {
    queued.set(key, { resolve, reject });
  });
  inFlight.set(key, promise);
  scheduleFlush();
  return promise;
}

/** Waits for the end of the frame so every request made during it rides one call. */
function scheduleFlush(): void {
  if (flushScheduled) return;
  flushScheduled = true;
  const run = () => {
    flushScheduled = false;
    flush();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else setTimeout(run, 0);
}

/** A request on the wire: the track version it was sent at, and who is waiting on it. */
interface Sent {
  version: number;
  waiter: Waiter;
}

/** Sends one trackCovers call per size for everything queued, then settles each waiter. */
function flush(): void {
  const batch = new Map<CoverSize, number[]>();
  const sent = new Map<string, Sent>();
  for (const [key, waiter] of queued) {
    const [size, id] = key.split(":");
    const trackId = Number(id);
    const ids = batch.get(size as CoverSize) ?? [];
    ids.push(trackId);
    batch.set(size as CoverSize, ids);
    sent.set(key, { version: versions.get(trackId) ?? 0, waiter });
  }
  queued.clear();

  for (const [size, ids] of batch) {
    trackCovers(ids, size)
      .then((entries) => {
        const byId = new Map(entries.map((entry) => [entry.track_id, entry.cover]));
        for (const trackId of ids) {
          const cover = byId.get(trackId);
          settle(trackId, size, sent, cover ? toSrc(cover.path) : null);
        }
      })
      .catch((error) => ids.forEach((trackId) => fail(trackId, size, sent, error)));
  }
}

/** Caches a fresh answer and releases the waiter; a stale answer is released uncached. */
function settle(trackId: number, size: CoverSize, sent: Map<string, Sent>, src: string | null): void {
  const key = keyOf(trackId, size);
  const record = sent.get(key);
  if (!record) return;
  if (record.version === (versions.get(trackId) ?? 0)) {
    srcCache.set(key, src);
    inFlight.delete(key);
  }
  record.waiter.resolve(src);
}

/** Releases a waiter with the failure and forgets the request, so the next ask retries. */
function fail(trackId: number, size: CoverSize, sent: Map<string, Sent>, error: unknown): void {
  const key = keyOf(trackId, size);
  const record = sent.get(key);
  if (!record) return;
  if (record.version === (versions.get(trackId) ?? 0)) inFlight.delete(key);
  record.waiter.reject(error);
}

/** Clears every cache and queue; tests only. */
export function resetTrackCoverBatch(): void {
  srcCache.clear();
  queued.clear();
  inFlight.clear();
  versions.clear();
  flushScheduled = false;
}
