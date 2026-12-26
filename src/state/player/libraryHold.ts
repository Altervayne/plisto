/*
 * The hold on the library player, one for the whole app: only one surface holds at a time, and only one
 * trim write runs at a time. Entering captures and pauses the library; leaving restores it, or waits for
 * a write in flight to settle first. A restore is dropped when the player moved since (another track,
 * playing, or the play head moved), so newer playback wins; entering again takes a waiting one back.
 * A surface entering while another holds takes the hold over, keeping the one capture. Pure over a
 * player port, so the rules test without React.
 */

/** The surfaces that hold the library. */
export type HoldSurface = "trackEditor" | "lyrics";

/** What the hold reads from and does to the player. */
export interface PlayerPort {
  read: () => { playing: boolean; trackId: number | null; positionSecs: number; startSeq: number };
  pause: () => void;
  stopPreview: () => void;
  /** Reseats the library's loaded track at `positionSecs`, playing when `play`. */
  restore: (positionSecs: number, play: boolean) => void;
}

/** The library as the editor found it. */
interface Capture {
  wasPlaying: boolean;
  hadTrack: boolean;
  trackId: number | null;
  positionSecs: number;
  startSeq: number;
}

export interface LibraryHold {
  /**
   * A session became visible: take back a restore still waiting when the player is where the last
   * session left it, else capture the library afresh. Another surface's hold is handed over, capture
   * kept, and that surface's later leave is ignored.
   */
  enter: (surface: HoldSurface) => void;
  /** The session was hidden or closed: stop a sounding preview, then restore now or after the write. */
  leave: (surface: HoldSurface) => void;
  /** A write replaced `trackId`'s file; a captured position on it no longer points at the same audio. */
  fileRewritten: (trackId: number) => void;
  /** Holds `work` until it settles. A newer write replaces an older one. */
  hold: (work: Promise<unknown>) => void;
  /** Whether a write is in flight now. */
  busy: () => boolean;
  /** Whether a surface holds the library or a restore waits on a write. */
  holding: () => boolean;
  /** What the hold found on entering, while a surface holds: what leaving brings back. */
  captured: () => { wasPlaying: boolean; hadTrack: boolean; trackId: number | null; startSeq: number } | null;
  /** Newer playback took over while `surface` holds: leaving restores nothing, though it still stops a preview. */
  forget: (surface: HoldSurface) => void;
}

/** How far the play head may sit from where the session left it and still count as unmoved. */
const POSITION_SLACK_SECS = 0.5;

/** The player as the session left it with a write in flight. A stopped preview leaves no position. */
interface LeftOn {
  trackId: number | null;
  positionSecs: number | null;
}

export function createLibraryHold(port: PlayerPort): LibraryHold {
  let capture: Capture | null = null;
  let holder: HoldSurface | null = null;
  let pending: Promise<unknown> | null = null;
  // Non-null while a restore waits on the write.
  let leftOn: LeftOn | null = null;

  // Whether the player is still where the session left it: same track, silent, play head in place.
  const unmoved = () => {
    if (!leftOn) return false;
    const now = port.read();
    if (now.playing || now.trackId !== leftOn.trackId) return false;
    const left = leftOn.positionSecs;
    return left == null || Math.abs(now.positionSecs - left) <= POSITION_SLACK_SECS;
  };

  const restore = () => {
    const held = capture;
    capture = null;
    leftOn = null;
    if (held?.hadTrack) port.restore(held.positionSecs, held.wasPlaying);
  };

  const settle = (work: Promise<unknown>) => {
    if (pending !== work) return;
    pending = null;
    if (!leftOn || holder) return;
    if (unmoved()) restore();
    else {
      capture = null;
      leftOn = null;
    }
  };

  return {
    enter: (surface) => {
      if (holder) {
        holder = surface;
        return;
      }
      const stayed = unmoved();
      const now = port.read();
      leftOn = null;
      if (!stayed) {
        capture = {
          wasPlaying: now.playing,
          hadTrack: now.trackId != null,
          trackId: now.trackId,
          positionSecs: now.positionSecs,
          startSeq: now.startSeq,
        };
      }
      if (now.playing) port.pause();
      holder = surface;
    },
    leave: (surface) => {
      if (holder !== surface) return;
      const now = port.read();
      const preview = now.playing && now.trackId == null;
      if (preview) port.stopPreview();
      holder = null;
      // A library track started since the capture: newer playback wins. The start count, not `playing`,
      // decides, since the pause sent on entering may not have been reported yet.
      if (now.playing && now.trackId != null && now.startSeq !== capture?.startSeq) {
        capture = null;
        return;
      }
      if (pending) leftOn = { trackId: now.trackId, positionSecs: preview ? null : now.positionSecs };
      else restore();
    },
    fileRewritten: (trackId) => {
      if (capture && capture.trackId === trackId) capture.positionSecs = 0;
    },
    hold: (work) => {
      pending = work;
      void work.then(
        () => settle(work),
        () => settle(work),
      );
    },
    busy: () => pending != null,
    holding: () => holder != null || leftOn != null,
    captured: () =>
      holder && capture
        ? {
            wasPlaying: capture.wasPlaying,
            hadTrack: capture.hadTrack,
            trackId: capture.trackId,
            startSeq: capture.startSeq,
          }
        : null,
    forget: (surface) => {
      if (holder === surface) capture = null;
    },
  };
}
