/*
 * A seek on the editor's transport, pure over its effects so the rules test without React. The main player
 * seeks itself. A sounding preview starts again from the new place the way Play starts one, the hold's
 * pause first. A stopped preview only moves its head, pinned so a late status of the last preview cannot
 * move it back, and the next Play starts there.
 */

// -- Utils Imports --
import { onMove, onStart } from "./previewHead";

// -- Type Imports --
import type { PreviewHead } from "./previewHead";
import type { TransportSource } from "./useLyricsTransport";

/** What a seek may do to the audio. */
export interface SeekEffects {
  seek: (secs: number) => void;
  take: () => void;
  preview: (fromSecs: number, toSecs: number) => void;
}

/** Seeks to `ms`, held inside the file, and returns the preview head after it. */
export function seekTransport(
  now: { source: TransportSource; sounding: boolean; head: PreviewHead; fileMs: number },
  ms: number,
  effects: SeekEffects,
): PreviewHead {
  const to = now.fileMs > 0 ? Math.min(Math.max(0, ms), now.fileMs) : Math.max(0, ms);
  if (now.source === "main") {
    effects.seek(to / 1000);
    return now.head;
  }
  if (!now.sounding) return onMove(now.head, to);
  effects.take();
  effects.preview(to / 1000, now.fileMs / 1000);
  return onStart(onMove(now.head, to));
}
