/*
 * The menu panel's rows: every pinned box in every mode with its item count, and whether it already holds
 * what the menu is about. One pass over the loaded items; it runs when the panel opens, never per row.
 */

// -- Unit Imports --
import { distinctPicks, pickKey } from "../../../state/pins/pinPicks";

// -- Type Imports --
import type { PinItemRow, PinRow } from "../../../types";
import type { PinPick } from "../../../state/pins/pinPicks";

/** How much of the picks a box holds: none, some of them, or all of them. */
export type PinHold = "none" | "some" | "all";

export interface PinPanelRow {
  id: number;
  label: string;
  count: number;
  hold: PinHold;
}

export function pinPanelRows(
  pins: readonly PinRow[],
  items: readonly PinItemRow[],
  picks: readonly PinPick[],
): PinPanelRow[] {
  const wanted = new Set(distinctPicks(picks).map(pickKey));
  const counts = new Map<number, number>();
  const held = new Map<number, Set<string>>();
  for (const row of items) {
    counts.set(row.pin_id, (counts.get(row.pin_id) ?? 0) + 1);
    const key = row.track_id != null ? `track:${row.track_id}` : `album:${row.album_id}`;
    if (!wanted.has(key)) continue;
    const set = held.get(row.pin_id);
    if (set) set.add(key);
    else held.set(row.pin_id, new Set([key]));
  }
  return pins.map((pin) => {
    const n = held.get(pin.id)?.size ?? 0;
    return {
      id: pin.id,
      label: pin.label,
      count: counts.get(pin.id) ?? 0,
      hold: n === 0 ? "none" : n >= wanted.size ? "all" : "some",
    };
  });
}
