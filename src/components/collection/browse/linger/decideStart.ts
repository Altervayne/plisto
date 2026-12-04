/*
 * How Play starts an album from Browse: continue the audible snippet's track at its heard position, or
 * start from track 1, or wait while the album's tracks are still loading.
 */

/** The snippet as the voice knows it. Times are in ms on the caller's clock. */
export interface LiveSnippet {
  albumId: number;
  trackId: number;
  startSecs: number;
  startedAt: number;
  lengthSecs: number;
  fadingOut: boolean;
}

export type StartDecision =
  | { kind: "continue"; index: number; secs: number }
  | { kind: "first" }
  | { kind: "wait" };

/**
 * `order` is the album's track ids in play order, or null while they have not loaded. A snippet counts
 * only while it is of this album, not fading out and before its end, and its track is in the order.
 */
export function decideStart(args: {
  albumId: number;
  snippet: LiveSnippet | null;
  order: readonly number[] | null;
  now: number;
}): StartDecision {
  const { albumId, snippet, order, now } = args;
  if (order == null) return { kind: "wait" };
  if (snippet == null || snippet.albumId !== albumId || snippet.fadingOut) return { kind: "first" };
  const heard = (now - snippet.startedAt) / 1000;
  if (heard < 0 || heard >= snippet.lengthSecs) return { kind: "first" };
  const index = order.indexOf(snippet.trackId);
  if (index < 0) return { kind: "first" };
  return { kind: "continue", index, secs: snippet.startSecs + heard };
}
