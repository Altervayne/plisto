/*
 * The file picker's keys, as the combobox reads them: focus stays in the search field, Up and Down move
 * the target over rows that can open, Enter opens it. Escape closes the popover; in the inline picker it
 * clears the query, and an empty query lets it pass. Pure, so the model tests without a DOM.
 */

// -- Utils Imports --
import { stepOpenable } from "./pickerModel";

// -- Type Imports --
import type { PickerRow } from "./pickerModel";

export type PickerMode = "popover" | "inline";

/** What a key does. `stay` is a key taken with nothing to do, such as Enter on a row that cannot open. */
export type PickerKeyResult =
  | { kind: "move"; target: number }
  | { kind: "open"; index: number }
  | { kind: "close" }
  | { kind: "clear" }
  | { kind: "stay" };

/** The row the keys act on: the one moved to, else the one the view targets. */
export function effectiveTarget(moved: number | null, viewTarget: number, count: number): number {
  const target = moved ?? viewTarget;
  return target < count ? target : -1;
}

/** The picker's answer to `key`, or null when the key is not the picker's. */
export function pickerKey(
  key: string,
  input: { rows: PickerRow[]; target: number; mode: PickerMode; query: string },
): PickerKeyResult | null {
  const { rows, target, mode, query } = input;
  switch (key) {
    case "ArrowDown":
      return { kind: "move", target: stepOpenable(rows, target, 1) };
    case "ArrowUp":
      return { kind: "move", target: stepOpenable(rows, target, -1) };
    case "Enter":
      return rows[target]?.state === "ok" ? { kind: "open", index: target } : { kind: "stay" };
    case "Escape":
      if (mode === "popover") return { kind: "close" };
      return query !== "" ? { kind: "clear" } : null;
    default:
      return null;
  }
}
