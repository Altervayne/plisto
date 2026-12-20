/*
 * The wind-down reads and its one action. The engine owns the state; each hook returns a bare primitive
 * so a position tick re-renders only what reads the ease.
 */

// -- Library Imports --
import { useEffect } from "react";
import { create } from "zustand";

// -- IPC Imports --
import { playerWindDown } from "../../lib/ipc";

// -- State Imports --
import { usePlayerStore } from "./store";

// -- Local Imports --
import { driftCancelledNext, markedRow, windDownDrifts, windDownEase, windDownPhase } from "./windDownModel";
import type { WindDownPhase } from "./windDownModel";

/** The phase the engine reports. */
export const useWindDownPhase = (): WindDownPhase =>
  usePlayerStore((s) => windDownPhase(s.status.wind_down));

const useDriftCancelled = create<{ cancelled: boolean }>(() => ({ cancelled: false }));

/** Whether the visualizer drifts to the calm scene now: in the ease or rested, and no manual pick has cancelled it. */
export function useWindDownDrifts(): boolean {
  const phase = useWindDownPhase();
  const cancelled = useDriftCancelled((s) => s.cancelled);
  useEffect(() => {
    if (cancelled && !windDownDrifts(phase)) useDriftCancelled.setState({ cancelled: false });
  }, [phase, cancelled]);
  return windDownDrifts(phase, cancelled);
}

/** Records a manual visualizer pick: during the ease or while rested it cancels the drift for this wind-down. */
export function cancelWindDownDrift(): void {
  const phase = windDownPhase(usePlayerStore.getState().status.wind_down);
  const cancelled = useDriftCancelled.getState().cancelled;
  useDriftCancelled.setState({ cancelled: driftCancelledNext(phase, cancelled, true) });
}

/** The queue row to mark "Rest after this", or null. */
export const useWindDownMarkRow = (): number | null =>
  usePlayerStore((s) => markedRow(s.status.wind_down));

/** The fade number the dim and the calm-scene drift follow: 0 before the ease, 1 once rested. */
export const useWindDownEase = (): number =>
  usePlayerStore((s) =>
    windDownEase(
      s.status.wind_down,
      s.status.position_secs,
      s.status.duration_secs,
    ),
  );

/** The rest row's track while rested, when the engine holds no current track; null otherwise. */
export const useRestedTrackId = (): number | null =>
  usePlayerStore((s) =>
    s.status.wind_down?.state === "rested"
      ? (s.queue[s.status.queue_index] ?? null)
      : null,
  );

/** Turns wind-down on or off. A refusal changes nothing, so a failed call is dropped. */
export function setWindDown(on: boolean): void {
  void playerWindDown(on).catch(() => {});
}
