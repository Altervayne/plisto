/*
 * A track's lyrics for the Player surfaces. A track is fetched when it starts, and the next track in the
 * queue is fetched ahead, so a gapless change shows its first line on time. Fetches go through one small
 * cache shared by every surface; an entry made at the previous start or later is reused, an older one is
 * fetched again so a sidecar edited outside the app shows on a later play. A file opened from outside the
 * library (a negative id) is fetched like a library track and comes back read-only; a stream item has no
 * lyrics here. A failed fetch reads as none and is not cached.
 *
 * A track's lyrics source can be picked from the foot menu. The pick lives here, in memory, for one track:
 * a change of track drops it. Each source of a track is cached on its own.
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

// Keyed by track and source ("1:" is the first source, "1:2" the third).
const cache = new Map<string, Entry>();

const cacheKey = (trackId: number, source: number | null): string => `${trackId}:${source ?? ""}`;

// -- Source pick --

let pick: { trackId: number; source: number } | null = null;
const pickListeners = new Set<(next: typeof pick) => void>();

function setPick(next: typeof pick): void {
  pick = next;
  pickListeners.forEach((l) => l(next));
}

/** Shows another of the track's lyrics sources (an index into the precedence order); 0 returns to the first. */
export function chooseLyricsSource(trackId: number, source: number): void {
  setPick(source > 0 ? { trackId, source } : null);
}

/**
 * The narrow reads the lyrics surfaces take from the player store, as plain functions so a test can pin
 * that a position tick changes none of them.
 */
export const lyricsSelectors = {
  startSeq: (s: PlayerStore): number => s.status.start_seq,
  nextTrackId: (s: PlayerStore): number | null => s.queue[s.status.queue_index + 1] ?? null,
  currentTrackId: (s: PlayerStore): number | null => s.queue[s.status.queue_index] ?? null,
};

/**
 * Fetches a track's lyrics through the cache. `startSeq` is the engine's start count at the call;
 * `source` picks one of the track's sources, the first when absent.
 */
export function fetchLyrics(trackId: number, startSeq: number, source?: number): Promise<LyricsView | null> {
  const key = cacheKey(trackId, source ?? null);
  const hit = cache.get(key);
  if (hit && hit.startSeq >= startSeq - 1) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.promise;
  }
  const read = source == null ? lyricsForTrack(trackId) : lyricsForTrack(trackId, undefined, source);
  const promise: Promise<LyricsView | null> = read.catch(() => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
    return null;
  });
  cache.delete(key);
  cache.set(key, { startSeq, promise });
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return promise;
}

/** Drops a track's cached lyrics, so the next read fetches them again. */
export function forgetLyrics(trackId: number): void {
  for (const key of [...cache.keys()]) if (key.startsWith(`${trackId}:`)) cache.delete(key);
}

/** The shape a fetched view makes. */
export function lyricsLoadOf(view: LyricsView | null): LyricsLoad {
  const doc = view?.doc ?? null;
  if (!view || !doc || doc.kind === "none") return NONE;
  return { shape: doc.kind === "plain" ? "plain" : "synced", view, doc };
}

/** An id the engine can have lyrics for: a library track or an opened file, not a stream item. */
function lyricsId(trackId: number | null, isStream: boolean): number | null {
  return trackId != null && !isStream ? trackId : null;
}

/** The lyrics of `trackId`, fetched on each track start, with the next queue track fetched ahead. */
export function useLyrics(trackId: number | null): LyricsLoad {
  const startSeq = usePlayerStore(lyricsSelectors.startSeq);
  const isStream = usePlayerStore(streamSelectors.isStream);
  const nextId = usePlayerStore(lyricsSelectors.nextTrackId);
  const currentId = usePlayerStore(lyricsSelectors.currentTrackId);
  const [loaded, setLoaded] = useState<{ trackId: number; load: LyricsLoad } | null>(null);
  const wanted = lyricsId(trackId, isStream);
  const ahead = lyricsId(nextId, isStream);
  const [picked, setPicked] = useState(pick);
  const source = picked && picked.trackId === wanted ? picked.source : undefined;

  useEffect(() => {
    setPicked(pick);
    pickListeners.add(setPicked);
    return () => void pickListeners.delete(setPicked);
  }, []);

  // A pick belongs to the track it was made on; only the playing track changing ends it, whichever id a
  // caller asks about.
  useEffect(() => {
    if (pick && pick.trackId !== currentId) setPick(null);
  }, [currentId]);

  useEffect(() => {
    if (wanted == null) return;
    let alive = true;
    void fetchLyrics(wanted, startSeq, source).then((view) => {
      // The read shows another source than the one picked (the list shifted, or the index is out of
      // range): drop the pick so the first source shows, never one the user did not choose.
      if (source != null && view && (view.source_index ?? 0) !== source) {
        cache.delete(cacheKey(wanted, source));
        if (pick?.trackId === wanted && pick.source === source) setPick(null);
        return;
      }
      if (alive) setLoaded({ trackId: wanted, load: lyricsLoadOf(view) });
    });
    return () => {
      alive = false;
    };
  }, [wanted, startSeq, source]);

  useEffect(() => {
    if (ahead != null) void fetchLyrics(ahead, startSeq);
  }, [ahead, startSeq]);

  if (wanted == null) return NONE;
  // A restart of the same track keeps what is shown while the refetch runs.
  return loaded?.trackId === wanted ? loaded.load : LOADING;
}
