/*
 * The lyrics clock: a local play position between engine statuses, which arrive too coarsely for a crisp
 * line change. Each status anchors the clock, the time elapsed since is added while playing, and a pause
 * holds it. A seek, a new item (cold or gapless) or another track re-anchors outright. Otherwise a status
 * that reads a little behind the running clock is not taken, so a line never steps back for a moment at
 * its boundary. Pure: the caller passes the time, so tests drive it with a fake clock.
 */

// -- Type Imports --
import type { PlayerStatus } from "../../types";

/** The status fields the clock reads. */
export type ClockStatus = Pick<
  PlayerStatus,
  "playing" | "track_id" | "position_secs" | "start_seq" | "seek_seq"
>;

export interface LyricsClock {
  /** The position, in ms, at `at`. */
  anchorMs: number;
  /** The caller's time, in ms, of the anchor. */
  at: number;
  playing: boolean;
  trackId: number | null;
  startSeq: number;
  seekSeq: number;
}

// About one status interval: a report that lags the running clock by less is the report's age, not drift.
export const BEHIND_TOLERANCE_MS = 250;

/** The position, in ms, at `now`. */
export function clockAt(clock: LyricsClock, now: number): number {
  return clock.playing ? clock.anchorMs + Math.max(0, now - clock.at) : clock.anchorMs;
}

/** Anchors the clock on a status received at `now`. `prev` is null for the first status. */
export function anchorClock(prev: LyricsClock | null, status: ClockStatus, now: number): LyricsClock {
  const reported = status.position_secs * 1000;
  const next: LyricsClock = {
    anchorMs: reported,
    at: now,
    playing: status.playing,
    trackId: status.track_id,
    startSeq: status.start_seq,
    seekSeq: status.seek_seq,
  };
  if (
    prev == null ||
    prev.trackId !== status.track_id ||
    prev.startSeq !== status.start_seq ||
    prev.seekSeq !== status.seek_seq
  ) {
    return next;
  }
  if (prev.playing && status.playing) {
    const running = clockAt(prev, now);
    const behind = running - reported;
    if (behind > 0 && behind < BEHIND_TOLERANCE_MS) return { ...next, anchorMs: running };
  }
  return next;
}
