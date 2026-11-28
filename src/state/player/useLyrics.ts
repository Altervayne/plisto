/*
 * A track's lyrics for the Player surfaces. A track is fetched when it starts, and the next track in the
 * queue is fetched ahead, so a gapless change shows its first line on time. Fetches go through one small
 * cache shared by every surface; an entry made at the previous start or later is reused, an older one is
 * fetched again so a sidecar edited outside the app shows on a later play. Streams and opened files
 * (negative ids) have no lyrics here. A failed fetch reads as none and is not cached.
 */

// -- Framework Imports --
import { useEffect, useState } from "react";

// -- IPC Imports --
import { lyricsForTrack } from "../../lib/ipc";

// -- State Imports --
import { streamSelectors, usePlayerStore } from "./store";
import type { PlayerStore } from "./store";

// -- Type Imports --
import type { LyricsDoc, LyricsView } from "../../types";

/** What a surface shows: still loading, nothing, untimed text, or timed lines (word stamps included). */
export type LyricsShape = "loading" | "none" | "plain" | "synced";

export interface LyricsLoad {
  shape: LyricsShape;
  /** The view behind `plain` and `synced`; null otherwise. */
  view: LyricsView | null;
  /** The document behind `plain` and `synced`; null otherwise. */
  doc: LyricsDoc | null;
}

const LOADING: LyricsLoad = { shape: "loading", view: null, doc: null };
const NONE: LyricsLoad = { shape: "none", view: null, doc: null };

// The current track, the one ahead, and a few recent ones a skip back may return to.
const CACHE_SIZE = 8;

interface Entry {
  startSeq: number;
  promise: Promise<LyricsView | null>;
}

const cache = new Map<number, Entry>();

/**
 * The narrow reads the lyrics surfaces take from the player store, as plain functions so a test can pin
 * that a position tick changes none of them.
 */
export const lyricsSelectors = {
  startSeq: (s: PlayerStore): number => s.status.start_seq,
  nextTrackId: (s: PlayerStore): number | null => s.queue[s.status.queue_index + 1] ?? null,
};

/** Fetches a library track's lyrics through the cache. `startSeq` is the engine's start count at the call. */
export function fetchLyrics(trackId: number, startSeq: number): Promise<LyricsView | null> {
  const hit = cache.get(trackId);
  if (hit && hit.startSeq >= startSeq - 1) {
    cache.delete(trackId);
    cache.set(trackId, hit);
    return hit.promise;
  }
  const promise: Promise<LyricsView | null> = lyricsForTrack(trackId).catch(() => {
    if (cache.get(trackId)?.promise === promise) cache.delete(trackId);
    return null;
  });
  cache.delete(trackId);
  cache.set(trackId, { startSeq, promise });
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return promise;
}

/** Drops a track's cached lyrics, so the next read fetches them again. */
export function forgetLyrics(trackId: number): void {
  cache.delete(trackId);
}

/** The shape a fetched view makes. */
export function lyricsLoadOf(view: LyricsView | null): LyricsLoad {
  const doc = view?.doc ?? null;
  if (!view || !doc || doc.kind === "none") return NONE;
  return { shape: doc.kind === "plain" ? "plain" : "synced", view, doc };
}

/** A library id the engine can have lyrics for: not a stream item, not an opened file. */
function lyricsId(trackId: number | null, isStream: boolean): number | null {
  return trackId != null && trackId > 0 && !isStream ? trackId : null;
}

/** The lyrics of `trackId`, fetched on each track start, with the next queue track fetched ahead. */
export function useLyrics(trackId: number | null): LyricsLoad {
  const startSeq = usePlayerStore(lyricsSelectors.startSeq);
  const isStream = usePlayerStore(streamSelectors.isStream);
  const nextId = usePlayerStore(lyricsSelectors.nextTrackId);
  const [loaded, setLoaded] = useState<{ trackId: number; load: LyricsLoad } | null>(null);
  const wanted = lyricsId(trackId, isStream);
  const ahead = lyricsId(nextId, isStream);

  useEffect(() => {
    if (wanted == null) return;
    let alive = true;
    void fetchLyrics(wanted, startSeq).then((view) => {
      if (alive) setLoaded({ trackId: wanted, load: lyricsLoadOf(view) });
    });
    return () => {
      alive = false;
    };
  }, [wanted, startSeq]);

  useEffect(() => {
    if (ahead != null) void fetchLyrics(ahead, startSeq);
  }, [ahead, startSeq]);

  if (wanted == null) return NONE;
  // A restart of the same track keeps what is shown while the refetch runs.
  return loaded?.trackId === wanted ? loaded.load : LOADING;
}
