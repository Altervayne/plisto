/*
 * The track-change count a visualizer frame carries. It follows the engine's item starts: a new item bumps it,
 * the same track again included (repeat one, a queue repeat, a replay), since the player reports each as a
 * fresh start. A seek or a pause does not. The first item seen reads 0.
 */

// -- Type Imports --
import type { PlayerStatus } from "../../types";

export type TrackSeq = (status: Pick<PlayerStatus, "track_id" | "start_seq">) => number;

export function createTrackSeq(): TrackSeq {
  let seq = 0;
  let key: string | null = null;
  return (status) => {
    const next = `${status.track_id}:${status.start_seq}`;
    if (next !== key) {
      if (key !== null) seq += 1;
      key = next;
    }
    return seq;
  };
}
