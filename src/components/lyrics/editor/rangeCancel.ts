/*
 * Whether a range the editor asked to play may still be taken back. The stop or pause it sends queues
 * behind the start, so it is only safe while that start has not fully reached the engine: no newer start,
 * no seek beyond the request's own, the same track, no later request from the editor, and the user has not
 * taken over the player. On the main player the request seeks before it plays, so that seek alone being
 * acknowledged still leaves the play to take back.
 */

/** The engine as the request found it, and the request's token. */
export interface RangeRequest {
  token: number;
  startSeq: number;
  seekSeq: number;
  trackId: number | null;
  /** The seeks the request itself sends: 1 on the main player, 0 for a preview. */
  ownSeeks: number;
}

/** The engine now, the editor's latest request, and whether the user's own playback dropped the hold. */
export interface RangeNow {
  latest: number;
  startSeq: number;
  seekSeq: number;
  trackId: number | null;
  dropped: boolean;
}

/** Whether cancelling `token` may stop or pause the player. */
export function rangeCancels(req: RangeRequest | null, token: number, now: RangeNow): boolean {
  if (req == null || req.token !== token || now.latest !== token || now.dropped) return false;
  const seeks = now.seekSeq - req.seekSeq;
  return now.startSeq === req.startSeq && seeks >= 0 && seeks <= req.ownSeeks && now.trackId === req.trackId;
}
