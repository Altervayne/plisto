/*
 * The automatic cover epoch: a counter every cover reader can follow to learn that a cover it read as
 * missing may exist now. Each window listens to `auto-covers-ready` itself; a burst of landed renders
 * bumps once per window of time, so a filling wall rereads in a few batched calls, not one per render. A
 * change of the automatic cover settings resets every cached cover instead, since a cover shown may no
 * longer be the one worn.
 */

// -- Library Imports --
import { listen } from "@tauri-apps/api/event";

// -- Local Imports --
import { invalidateAllAlbumCovers, refreshMissingAlbumCovers } from "../../albums/albumCoverBatch";
import { invalidateAllTrackCovers, refreshMissingTrackCovers } from "../trackCoverBatch";

// -- IPC Imports --
import { AUTO_COVERS_READY_EVENT } from "../../../lib/ipc";

/** How long landed renders gather before one reread. */
export const READY_GATHER_MS = 400;

let epoch = 0;
let resets = 0;
let gathering: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** Bumped whenever a cover read as missing may exist now. */
export function autoCoverEpoch(): number {
  return epoch;
}

/** Bumped whenever every cached cover must be read again, a cover shown included. */
export function autoCoverResets(): number {
  return resets;
}

/** Subscribes to epoch bumps; returns the unsubscribe. */
export function subscribeAutoCoverEpoch(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Refreshes the covers read as missing, at once. */
export function bumpAutoCoverEpoch(): void {
  epoch++;
  refreshMissingAlbumCovers();
  refreshMissingTrackCovers();
  listeners.forEach((listener) => listener());
}

/** Drops every cached cover, for a change of which automatic cover an item wears. */
export function resetAutoCovers(): void {
  resets++;
  epoch++;
  invalidateAllAlbumCovers();
  invalidateAllTrackCovers();
  listeners.forEach((listener) => listener());
}

/** Gathers landed renders into one bump. */
export function noteAutoCoverReady(): void {
  if (gathering !== null) return;
  gathering = setTimeout(() => {
    gathering = null;
    bumpAutoCoverEpoch();
  }, READY_GATHER_MS);
}

/** Follows `auto-covers-ready` in this window and returns the teardown. */
export function listenAutoCoversReady(): () => void {
  let unlisten: (() => void) | null = null;
  let live = true;
  void listen(AUTO_COVERS_READY_EVENT, noteAutoCoverReady)
    .then((fn) => {
      if (live) unlisten = fn;
      else fn();
    })
    .catch(() => {});
  return () => {
    live = false;
    unlisten?.();
  };
}
