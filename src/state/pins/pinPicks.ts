/*
 * What a menu hands a pinned box: tracks and albums, each by id. Pure over the loaded item rows, so the
 * same plan answers the panel's checks and the write that follows. A box holds each thing once, so a
 * pick it already holds is never written again.
 */

// -- Type Imports --
import type { PinItemRow } from "../../types";

/** One thing to add: a track by its id, or an album by its id. A single is its member track. */
export interface PinPick {
  kind: "track" | "album";
  id: number;
}

/** A pick's identity, the same shape a stored row's track or album reads as. */
export function pickKey(pick: PinPick): string {
  return `${pick.kind}:${pick.id}`;
}

/** The picks with repeats dropped, in first-seen order. */
export function distinctPicks(picks: readonly PinPick[]): PinPick[] {
  const seen = new Set<string>();
  return picks.filter((pick) => {
    const key = pickKey(pick);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What a box would take of the picks: the ones it lacks, and how many distinct picks there were. */
export interface PickPlan {
  missing: PinPick[];
  total: number;
}

export function planPicks(items: readonly PinItemRow[], pinId: number, picks: readonly PinPick[]): PickPlan {
  const distinct = distinctPicks(picks);
  const wanted = new Set(distinct.map(pickKey));
  const held = new Set<string>();
  for (const row of items) {
    if (row.pin_id !== pinId) continue;
    const key = row.track_id != null ? `track:${row.track_id}` : `album:${row.album_id}`;
    if (wanted.has(key)) held.add(key);
  }
  return { missing: distinct.filter((pick) => !held.has(pickKey(pick))), total: distinct.length };
}
