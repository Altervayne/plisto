/*
 * The play head of the editor's preview between plays, pure so its rules test without React. A preview
 * that ends on its own leaves the head where it stopped, at most the file's length. Once the user stops
 * it, moves the head or picks another track, the head is pinned: a late status of the ended preview
 * cannot move it. The next play unpins it.
 */

// -- Utils Imports --
import { anchorClock, clockAt } from "../../../state/player/lyricsClock";

// -- Type Imports --
import type { ClockStatus, LyricsClock } from "../../../state/player/lyricsClock";

export interface PreviewHead {
  clock: LyricsClock | null;
  headMs: number;
  pinned: boolean;
}

// A preview that stops this close to the end of the file ran out rather than being stopped. One status
// interval, the age a report can have when the engine stops at the out-point.
const END_SLACK_MS = 250;

const previewing = (c: { playing: boolean; trackId: number | null }) => c.playing && c.trackId == null;

/** The head held at most at the file's end, the end itself when it is that close. */
function clampHead(ms: number, fileMs: number): number {
  if (fileMs <= 0) return Math.max(0, ms);
  return fileMs - ms < END_SLACK_MS ? fileMs : Math.max(0, ms);
}

/** A first look at the engine, before any status arrives. */
export function headFrom(status: ClockStatus, now: number): PreviewHead {
  return { clock: anchorClock(null, status, now), headMs: 0, pinned: false };
}

/** An engine status at `now`. A preview that ended unpinned leaves the head where it stopped. */
export function onStatus(head: PreviewHead, status: ClockStatus, now: number, fileMs: number): PreviewHead {
  const was = head.clock;
  const ended = was != null && previewing(was) && !(status.playing && status.track_id == null);
  const headMs = ended && !head.pinned ? clampHead(clockAt(was, now), fileMs) : head.headMs;
  return { ...head, clock: anchorClock(was, status, now), headMs };
}

/** The user stopped a sounding preview at `now`: the head stays where it was heard. */
export function onStop(head: PreviewHead, now: number, fileMs: number): PreviewHead {
  const headMs = head.clock ? clampHead(clockAt(head.clock, now), fileMs) : head.headMs;
  return { ...head, headMs, pinned: true };
}

/** The user moved the head, or picked another track, which starts at 0. */
export function onMove(head: PreviewHead, ms: number): PreviewHead {
  return { ...head, headMs: Math.max(0, ms), pinned: true };
}

/** Where the next preview starts: the head, or the top again once the head reached the end. */
export function startOf(head: PreviewHead, fileMs: number): number {
  return fileMs > 0 && head.headMs >= fileMs ? 0 : head.headMs;
}

/** A preview starts: later statuses of it may move the head again when it ends. */
export function onStart(head: PreviewHead): PreviewHead {
  return { ...head, pinned: false };
}
