/*
 * How Play on the shelf starts its album, outside React so a start still waiting on the album's tracks
 * outlives the Browse pane it was asked from. An audible snippet of the album is continued in place with
 * a ramp; anything else cuts the snippet and starts from track 1.
 */

// -- State Imports --
import { useOrganizeStore } from "../../../state/organize/store";
import { usePlayerStore } from "../../../state/player/store";
import { cutBrowseSnippet, liveBrowseSnippet } from "../../../state/collection/browseSnippet";

// -- Utils Imports --
import { compareMemberOrder } from "../../albums/albumLayout";
import { decideStart } from "./linger/decideStart";
import { LINGER } from "./linger/lingerTiming";

// -- Type Imports --
import type { PlaybackSource, PlayFrom } from "../../../types";

/**
 * A start under way: `cancel` drops it while it still waits on the tracks. A start of anything else
 * in the meantime drops it too.
 */
export interface BrowseStart {
  cancel: () => void;
}

/** The album's track ids in play order, or null before the organize projection has loaded. */
function playOrder(albumId: number): number[] | null {
  const s = useOrganizeStore.getState();
  if (!s.orgReady) return null;
  return s.org.membership
    .filter((r) => r.album_id === albumId)
    .sort(compareMemberOrder)
    .map((r) => r.track_id);
}

/** Where a play from Browse came from, for the play log. */
export const BROWSE_FROM: PlayFrom = { kind: "browse" };

function playFirst(order: number[], source: PlaybackSource): void {
  if (order.length > 0) usePlayerStore.getState().actions.play(order, 0, source, undefined, BROWSE_FROM);
}

/**
 * Starts `albumId`, replacing the queue. `now` is on the `performance.now()` clock the snippet's start
 * is stamped with.
 */
export function startBrowseAlbum(albumId: number, source: PlaybackSource, now: number): BrowseStart {
  const order = playOrder(albumId);
  const snippet = liveBrowseSnippet();
  const choice = decideStart({ albumId, snippet, order, now });
  if (choice.kind === "continue" && order && snippet) {
    // The snippet stays up: the engine ramps from its gain, and the new start count retires the voice.
    // An engine whose snippet is gone by the time this lands plays from track 1 instead.
    usePlayerStore
      .getState()
      .actions.playAt(order, choice.index, choice.secs, LINGER.continueRampMs, snippet.startSeq, source, BROWSE_FROM);
    return { cancel: () => {} };
  }
  cutBrowseSnippet();
  if (order) {
    playFirst(order, source);
    return { cancel: () => {} };
  }
  const seq = usePlayerStore.getState().status.start_seq;
  const unwatch = () => {
    unwatchTracks();
    unwatchPlayer();
  };
  const unwatchTracks = useOrganizeStore.subscribe(() => {
    const ready = playOrder(albumId);
    if (!ready) return;
    unwatch();
    playFirst(ready, source);
  });
  const unwatchPlayer = usePlayerStore.subscribe((s) => {
    if (s.status.start_seq !== seq) unwatch();
  });
  return { cancel: unwatch };
}

/** Whether the album has a track to play, or may still have once its tracks load. */
export function browseAlbumPlayable(albumId: number): boolean {
  const order = playOrder(albumId);
  return order == null || order.length > 0;
}
