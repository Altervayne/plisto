/*
 * The wind-down reads and its one action. The engine owns the state; each hook returns a bare primitive
 * so a position tick re-renders only what reads the ease.
 */

// -- IPC Imports --
import { playerWindDown } from "../../lib/ipc";

// -- State Imports --
import { usePlayerStore } from "./store";

// -- Local Imports --
import { markedRow, windDownEase, windDownPhase } from "./windDownModel";
import type { WindDownPhase } from "./windDownModel";

/** The phase the engine reports. */
export const useWindDownPhase = (): WindDownPhase =>
  usePlayerStore((s) => windDownPhase(s.status.wind_down));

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
