/*
 * Whether our snippet still owns the engine, like rangeCancels. The snippet is a preview, so the engine
 * reports no track; a changed start count, a track id, a seated or connecting stream or a newer request
 * of ours means something else started (a media key, a Play elsewhere, the natural end) and the snippet is dead: the UI clears at once
 * and never sends a stop that would cut the newcomer.
 */

/** The engine as the request found it, and the request's token. */
export interface SnippetRequest {
  token: number;
  startSeq: number;
}

/** The engine now, and our latest request's token. */
export interface SnippetNow {
  latest: number;
  startSeq: number;
  trackId: number | null;
  /** A plugin stream is seated or connecting. A snippet only ever starts with none. */
  stream: boolean;
}

/** Whether the snippet requested as `token` still owns the engine. */
export function snippetOwned(req: SnippetRequest | null, token: number, now: SnippetNow): boolean {
  if (req == null || req.token !== token || now.latest !== token) return false;
  return now.startSeq === req.startSeq && now.trackId === null && !now.stream;
}
