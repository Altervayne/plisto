// -- Framework Imports --
import { useEffect, useState } from "react";

// -- State Imports --
import { usePlayerStore } from "./store";
import type { PlayerStore } from "./store";

// -- Local Imports --
import { anchorClock, clockAt } from "./lyricsClock";
import { lineAt, nextLineIn } from "./lyricsTimeline";
import type { LyricsTimeline } from "./lyricsTimeline";

/**
 * Calls `onStatus` for each engine status outside React, so a position tick renders nothing. Returns the
 * unsubscribe.
 */
export function subscribeStatus(onStatus: (status: PlayerStore["status"]) => void): () => void {
  return usePlayerStore.subscribe((s, prev) => {
    if (s.status !== prev.status) onStatus(s.status);
  });
}

/**
 * The row of `timeline` playing now, -1 before the first line. It follows the engine through the lyrics
 * clock and a timer set for the next line's start, and sets state only when the line changes.
 */
export function useLyricsLine(timeline: LyricsTimeline): number {
  const [row, setRow] = useState(() =>
    lineAt(timeline, usePlayerStore.getState().status.position_secs * 1000),
  );

  useEffect(() => {
    let clock = anchorClock(null, usePlayerStore.getState().status, performance.now());
    let timer: number | undefined;

    const update = () => {
      window.clearTimeout(timer);
      const pos = clockAt(clock, performance.now());
      setRow(lineAt(timeline, pos));
      if (!clock.playing) return;
      const wait = nextLineIn(timeline, pos);
      // One ms past the start, so the timer lands inside the next line rather than on its boundary.
      if (wait != null) timer = window.setTimeout(update, wait + 1);
    };

    update();
    const unsubscribe = subscribeStatus((status) => {
      clock = anchorClock(clock, status, performance.now());
      update();
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [timeline]);

  return row;
}
