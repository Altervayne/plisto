// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- State Imports --
import { usePlayerActions, usePlayerStatus, usePlayerStore } from "../../../state/player/store";
import { useLyricsHeld, useLyricsHold } from "../../../state/lyrics/hold";
import { clockAt } from "../../../state/player/lyricsClock";
import { subscribeStatus } from "../../../state/player/useLyricsLine";

// -- IPC Imports --
import { playerPreview } from "../../../lib/ipc";

// -- Utils Imports --
import { headFrom, onMove, onStart, onStatus, onStop, startOf } from "./previewHead";
import { rangeCancels } from "./rangeCancel";
import { seekTransport } from "./transportSeek";

// -- Type Imports --
import type { PreviewHead } from "./previewHead";
import type { RangeRequest } from "./rangeCancel";

/** Where the editor's audio comes from: the main player on its current track, or a preview. */
export type TransportSource = "main" | "preview";

export interface LyricsTransport {
  source: TransportSource;
  sounding: boolean;
  /** The play head shown, in seconds. */
  shownSecs: number;
  durationSecs: number;
  /** The play head now, in ms, read at key time. */
  positionMs: () => number;
  toggle: () => void;
  /** Stops a sounding preview; false when there was none. */
  stopPreview: () => boolean;
  /** Moves the play head: a seek on the main player, a stopped preview's start otherwise. */
  moveTo: (ms: number) => void;
  /** Seeks to `ms`: the main player, a sounding preview from there, or a stopped preview's start. */
  seekTo: (ms: number) => void;
  /**
   * Plays `fromMs` to `toMs`: a seek and play on the main player, a preview of that span otherwise. Returns
   * a token for `cancelRange`.
   */
  playRange: (fromMs: number, toMs: number) => number;
  /**
   * Takes back the `playRange` that returned `token` while its start is still on its way: the stop or pause
   * queues behind it, so it never plays. Anything newer, from the editor or the user, is left alone.
   */
  cancelRange: (token: number) => void;
  /** Stops what sounds: Stop on a preview, Pause on the main player. */
  halt: () => void;
  /** Whether audio sounds now, read at call time. */
  isSounding: () => boolean;
  /** Changes whenever the play head jumps: a seek or move here, or a seek or new start on the player. */
  seekMark: () => string;
}

/**
 * The editor's transport. With no hold and the track the main player's current one, it drives the main
 * player and reads its clock. Otherwise it previews the file from the play head under the Lyrics hold,
 * taken on the first play. A preview cannot pause: Stop ends it and leaves the play head where it stopped,
 * and the next play is a new preview from there, or from the top once the head reached the end. A seek
 * while it sounds is a new preview from the seek point.
 * While a preview sounds the engine reports the file's own position with no track, so the same lyrics
 * clock runs on it between statuses. `playRange` plays one span, as the Words pass loops a line: a seek on
 * the main player, a preview of just that span under the same hold otherwise.
 */
export function useLyricsTransport(trackId: number, path: string | null, fileSecs: number): LyricsTransport {
  const status = usePlayerStatus();
  const held = useLyricsHeld();
  const { toggle: togglePlayer, endPreview: stopPlayer, pause, seek } = usePlayerActions();
  const source: TransportSource = held == null && status.track_id === trackId ? "main" : "preview";
  const sounding = source === "main" ? status.playing : status.playing && status.track_id == null;
  const durationSecs = source === "main" ? status.duration_secs : fileSecs;
  const fileMs = fileSecs * 1000;
  const head = useRef<PreviewHead | null>(null);
  head.current ??= headFrom(usePlayerStore.getState().status, performance.now());
  // The head the readout shows; the ref is the truth, read at key time.
  const [headMs, setHeadMs] = useState(0);
  const live = useRef({ source, sounding, fileMs });
  const seeks = useRef(0);
  // Every play, seek or move, so a range cancelled late leaves a newer one alone.
  const requests = useRef(0);
  const range = useRef<RangeRequest | null>(null);
  live.current = { source, sounding, fileMs };

  const update = useCallback((next: PreviewHead) => {
    head.current = next;
    setHeadMs(next.headMs);
  }, []);

  // Another track starts at its top, pinned so the last track's ending preview cannot move it.
  useEffect(() => {
    if (head.current) update(onMove(head.current, 0));
    return () => {
      if (live.current.source === "preview" && live.current.sounding) stopPlayer();
    };
  }, [trackId, stopPlayer, update]);

  useEffect(
    () =>
      subscribeStatus((next) => {
        if (head.current) update(onStatus(head.current, next, performance.now(), live.current.fileMs));
      }),
    [update],
  );

  const positionMs = useCallback(() => {
    const now = head.current;
    if (!now) return 0;
    const { source: from, sounding: on } = live.current;
    if ((from === "main" || on) && now.clock) return clockAt(now.clock, performance.now());
    return now.headMs;
  }, []);

  const stopPreview = useCallback(() => {
    if (live.current.source !== "preview" || !live.current.sounding || !head.current) return false;
    update(onStop(head.current, performance.now(), live.current.fileMs));
    stopPlayer();
    return true;
  }, [stopPlayer, update]);

  const toggle = useCallback(() => {
    if (live.current.source === "main") {
      togglePlayer();
      return;
    }
    requests.current += 1;
    if (stopPreview() || !path || !head.current) return;
    // The hold's pause reaches the engine before the preview, so it never pauses the preview instead.
    useLyricsHold.getState().take();
    const from = startOf(head.current, live.current.fileMs);
    update(onStart(head.current));
    void playerPreview(path, from / 1000, fileSecs).catch(() => {});
  }, [togglePlayer, stopPreview, update, path, fileSecs]);

  const moveTo = useCallback(
    (ms: number) => {
      seeks.current += 1;
      requests.current += 1;
      if (live.current.source === "main") {
        seek(Math.max(0, ms) / 1000);
        return;
      }
      stopPreview();
      if (head.current) update(onMove(head.current, ms));
    },
    [seek, stopPreview, update],
  );

  const seekTo = useCallback(
    (ms: number) => {
      seeks.current += 1;
      requests.current += 1;
      if (!head.current) return;
      const { source: from, sounding: on, fileMs: length } = live.current;
      const next = seekTransport({ source: from, sounding: on, head: head.current, fileMs: length }, ms, {
        seek,
        take: () => useLyricsHold.getState().take(),
        preview: (fromSecs, toSecs) => {
          if (path) void playerPreview(path, fromSecs, toSecs).catch(() => {});
        },
      });
      if (next !== head.current) update(next);
    },
    [seek, update, path],
  );

  const playRange = useCallback(
    (fromMs: number, toMs: number) => {
      seeks.current += 1;
      requests.current += 1;
      const token = requests.current;
      const engine = usePlayerStore.getState().status;
      const main = live.current.source === "main";
      range.current = {
        token,
        startSeq: engine.start_seq,
        seekSeq: engine.seek_seq,
        trackId: engine.track_id,
        ownSeeks: main ? 1 : 0,
      };
      const from = Math.max(0, fromMs);
      if (main) {
        seek(from / 1000);
        if (!live.current.sounding) togglePlayer();
        return token;
      }
      if (!path || !head.current) return token;
      useLyricsHold.getState().take();
      update(onStart(onMove(head.current, from)));
      void playerPreview(path, from / 1000, Math.max(from, toMs) / 1000).catch(() => {});
      return token;
    },
    [seek, togglePlayer, update, path],
  );

  const cancelRange = useCallback(
    (token: number) => {
      const engine = usePlayerStore.getState().status;
      const now = {
        latest: requests.current,
        startSeq: engine.start_seq,
        seekSeq: engine.seek_seq,
        trackId: engine.track_id,
        dropped: useLyricsHold.getState().held?.kind === "dropped",
      };
      if (!rangeCancels(range.current, token, now)) return;
      requests.current += 1;
      if (live.current.source === "main") {
        pause();
        return;
      }
      if (head.current) update(onMove(head.current, head.current.headMs));
      stopPlayer();
    },
    [pause, stopPlayer, update],
  );

  const halt = useCallback(() => {
    if (live.current.source === "main") {
      if (live.current.sounding) pause();
      return;
    }
    stopPreview();
  }, [pause, stopPreview]);

  const isSounding = useCallback(() => live.current.sounding, []);

  const seekMark = useCallback(() => {
    const { seek_seq, start_seq } = usePlayerStore.getState().status;
    return `${seeks.current}:${seek_seq}:${start_seq}`;
  }, []);

  const shownSecs = source === "main" || sounding ? status.position_secs : headMs / 1000;
  return {
    source,
    sounding,
    shownSecs,
    durationSecs,
    positionMs,
    toggle,
    stopPreview,
    moveTo,
    seekTo,
    playRange,
    cancelRange,
    halt,
    isSounding,
    seekMark,
  };
}
