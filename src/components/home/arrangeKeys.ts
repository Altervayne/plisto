/*
 * The keyboard on an arranged box. Ctrl+Arrow is the reorder, from the box or any control inside it. The
 * drag sensor's own key handler never reaches the box: it would lift the box on Enter or Space pressed on
 * a child control (remove, size chip, layout switch), so those keys stay with the control.
 */

// -- Type Imports --
import type { useSortable } from "@dnd-kit/sortable";

type Listeners = ReturnType<typeof useSortable>["listeners"];

/** The sortable listeners with the key handler taken out, leaving the pointer drag. */
export function pointerListeners(listeners: Listeners): NonNullable<Listeners> {
  const { onKeyDown: _keys, ...pointer } = listeners ?? {};
  return pointer;
}

/** The slots a keydown moves the box: -1 back, 1 forward, 0 for a key that is not the reorder. */
export function reorderStep(key: string, ctrl: boolean): -1 | 0 | 1 {
  if (!ctrl) return 0;
  if (key === "ArrowLeft" || key === "ArrowUp") return -1;
  if (key === "ArrowRight" || key === "ArrowDown") return 1;
  return 0;
}
