/*
 * The play-history reads for the Home previews: the recently- and most-played track ids fetched on
 * mount and on each recorded play, mapped through the in-memory track index to rows. The engine records
 * plays by id alone, so the ids resolve here against the same full library snapshot the player queue
 * reads. An id with no row - gone since it last played - drops out, and a cold empty result yields an
 * empty list.
 */

// -- Framework Imports --
import { useEffect, useMemo, useState } from "react";

// -- State Imports --
import { useTracks } from "../store";
import { usePlaysVersion } from "./store";

// -- Utils Imports --
import { withRetry } from "../../lib/withRetry";

// -- IPC Imports --
import {
  getMostPlayed,
  getMostPlayedRows,
  getPlayTimeline,
  getRecentlyPlayed,
  getRecentlyPlayedRows,
  getRediscoverRows,
} from "../../lib/ipc";

// -- Type Imports --
import type { HistoryLens } from "../shell/store";
import type { HistoryRow, HistoryStat, PlayEvent, TrackRow } from "../../types";

/**
 * Resolves play-history ids to their library rows in id order, dropping any id the index no longer
 * carries. Pure so the previews and the tests read one source.
 */
export function resolveTrackRows(ids: number[], tracks: TrackRow[]): TrackRow[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const rows: TrackRow[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (row) rows.push(row);
  }
  return rows;
}

/** A history read's rows, and whether a read has answered yet. */
export interface HistoryRead {
  rows: TrackRow[];
  /** False until a read answers. A read that fails every retry leaves it as it was, never an empty answer. */
  resolved: boolean;
}

/**
 * Fetches a history query on mount and on each recorded play, then keeps its ids resolved against the
 * live track index. The plays version rises after the insert lands, so the refetch reads the new row in.
 */
function usePlayHistory(fetchIds: (limit: number) => Promise<number[]>, limit: number): HistoryRead {
  const tracks = useTracks();
  const playsVersion = usePlaysVersion();
  const [ids, setIds] = useState<number[]>([]);
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    let alive = true;
    void withRetry(() => fetchIds(limit))
      .then((result) => {
        if (!alive) return;
        setIds(result);
        setResolved(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [fetchIds, limit, playsVersion]);

  const rows = useMemo(() => resolveTrackRows(ids, tracks), [ids, tracks]);
  return useMemo(() => ({ rows, resolved }), [rows, resolved]);
}

/** The most recently played tracks, newest first, resolved to rows. */
export function useRecentlyPlayed(limit: number): TrackRow[] {
  return usePlayHistory(getRecentlyPlayed, limit).rows;
}

/** The most recently played tracks with whether the read has answered, for a reader that must not act on
 *  the empty list a read starts from. */
export function useRecentlyPlayedRead(limit: number): HistoryRead {
  return usePlayHistory(getRecentlyPlayed, limit);
}

/** The most played tracks by weighted score, highest first, resolved to rows. */
export function useMostPlayed(limit: number): TrackRow[] {
  return usePlayHistory(getMostPlayed, limit).rows;
}

/**
 * Every played track's raw play count and last play (unix seconds), keyed by track id, for the Home boxes'
 * play lines. Refetches on mount and on each recorded play; a failed read keeps the last map.
 */
export function usePlayStats(): Map<number, HistoryStat> {
  const playsVersion = usePlaysVersion();
  const [stats, setStats] = useState<Map<number, HistoryStat>>(() => new Map());

  useEffect(() => {
    let alive = true;
    void getMostPlayedRows()
      .then((rows) => {
        if (!alive) return;
        setStats(new Map(rows.map((r) => [r.track_id, { lastPlayedAt: r.last_played_at, playCount: r.play_count }])));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [playsVersion]);

  return stats;
}

/**
 * The full History listing for a lens: every play-log row (unbounded), resolved to library rows in
 * the read's order, plus a stat map the trailing column reads. Refetches on mount and on each recorded
 * play. An id whose track is gone drops from both the rows and the stats, so the two never disagree.
 */
export function useHistory(
  lens: HistoryLens,
  since?: number,
): { rows: TrackRow[]; stats: Map<number, HistoryStat> } {
  const tracks = useTracks();
  const playsVersion = usePlaysVersion();
  const [historyRows, setHistoryRows] = useState<Array<HistoryStat & { track_id: number }>>([]);

  useEffect(() => {
    let alive = true;
    // `since` windows the most-played ranking only; the recent list has no window.
    const load = lens === "recent" ? getRecentlyPlayedRows() : getMostPlayedRows(undefined, since);
    void load
      .then((result) => {
        if (alive) {
          setHistoryRows(
            result.map((r) => ({
              track_id: r.track_id,
              lastPlayedAt: r.last_played_at,
              playCount: r.play_count,
            })),
          );
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [lens, since, playsVersion]);

  return useMemo(() => {
    const rows = resolveTrackRows(
      historyRows.map((r) => r.track_id),
      tracks,
    );
    // Stats only for the ids that survived the resolve, so a gone track leaves no orphan stat behind.
    const surviving = new Set(rows.map((r) => r.id));
    const stats = new Map<number, HistoryStat>();
    for (const r of historyRows) {
      if (surviving.has(r.track_id)) {
        stats.set(r.track_id, { lastPlayedAt: r.lastPlayedAt, playCount: r.playCount });
      }
    }
    return { rows, stats };
  }, [historyRows, tracks]);
}

/** Rediscover wants tracks quiet for this long, in seconds. */
const REDISCOVER_QUIET_SECS = 60 * 24 * 60 * 60;

/** Rediscover wants tracks played at least this many times. */
const REDISCOVER_MIN_PLAYS = 3;

/** Rows asked beyond the limit, so tracks dropped as missing leave the box full. */
const REDISCOVER_MARGIN = 2;

/** A Rediscover read: the present tracks in the read's order with their play stats. */
export interface RediscoverRead {
  rows: TrackRow[];
  stats: Map<number, HistoryStat>;
  /** False until a read answers; a read that fails every retry leaves it as it was. */
  resolved: boolean;
}

/**
 * Resolves Rediscover rows against the library, keeping present tracks only: the read has no tracks
 * join, so an unknown id or a track gone from disk drops here, from the rows and the stats alike. The
 * result is cut to `limit` after the drop.
 */
export function resolveRediscover(
  history: HistoryRow[],
  tracks: TrackRow[],
  limit = Infinity,
): { rows: TrackRow[]; stats: Map<number, HistoryStat> } {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const rows: TrackRow[] = [];
  const stats = new Map<number, HistoryStat>();
  for (const h of history) {
    if (rows.length >= limit) break;
    const row = byId.get(h.track_id);
    if (!row || row.missing_at != null) continue;
    rows.push(row);
    stats.set(h.track_id, { lastPlayedAt: h.last_played_at, playCount: h.play_count });
  }
  return { rows, stats };
}

/**
 * Tracks played at least three times and not in the last 60 days, most played first. Fetches on mount and
 * on each recorded play through the shared retry; a read that fails every retry leaves `resolved` false,
 * never an empty answer.
 */
export function useRediscover(limit: number): RediscoverRead {
  const tracks = useTracks();
  const playsVersion = usePlaysVersion();
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    let alive = true;
    const before = Math.floor(Date.now() / 1000) - REDISCOVER_QUIET_SECS;
    void withRetry(() => getRediscoverRows(REDISCOVER_MIN_PLAYS, before, limit * REDISCOVER_MARGIN))
      .then((result) => {
        if (!alive) return;
        setHistory(result);
        setResolved(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [limit, playsVersion]);

  const present = useMemo(() => resolveRediscover(history, tracks, limit), [history, tracks, limit]);
  return useMemo(() => ({ ...present, resolved }), [present, resolved]);
}

/**
 * One resolved timeline entry: the play's own id, its library row, when it played, and whether it ran
 * to the end. Keyed by playId, so a repeat of the same track stays a distinct entry.
 */
export interface TimelineEntry {
  playId: number;
  track: TrackRow;
  playedAt: number;
  completed: boolean;
}

/**
 * The full play-log timeline (unbounded), every listen resolved to its library row in the read's
 * newest-first order. Refetches on mount and on each recorded play. A repeat is kept - the log is
 * chronological, not deduped - and an event whose track is gone drops out, so no orphan entry survives.
 */
export function usePlayTimeline(): TimelineEntry[] {
  const tracks = useTracks();
  const playsVersion = usePlaysVersion();
  const [events, setEvents] = useState<PlayEvent[]>([]);

  useEffect(() => {
    let alive = true;
    void getPlayTimeline()
      .then((result) => {
        if (alive) setEvents(result);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [playsVersion]);

  return useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t] as const));
    const entries: TimelineEntry[] = [];
    for (const e of events) {
      const track = byId.get(e.track_id);
      if (track) {
        entries.push({ playId: e.play_id, track, playedAt: e.played_at, completed: e.completed });
      }
    }
    return entries;
  }, [events, tracks]);
}
