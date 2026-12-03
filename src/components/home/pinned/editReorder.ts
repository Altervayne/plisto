/*
 * The edit strip's reorder, as pure steps: what each event a drag raises (lift, move, drop, cancel) says
 * and what order a drop leaves. The strip feeds it the events @dnd-kit reports for the pointer and the
 * keyboard alike, so one place words the announcement and decides the order.
 */

// -- Unit Imports --
import { movedIds } from "./pinItems";

/** One event of a reorder: the lifted item and the item it is over, when there is one. */
export interface EditStep {
  kind: "lifted" | "moved" | "dropped" | "cancelled";
  activeId: number;
  overId: number | null;
}

/** What a step says and leaves: the line's variables, and the new order when a drop moved something. */
export interface EditOutcome {
  vars: { title: string; position: number; total: number };
  order: number[] | null;
}

/** The outcome of a step over the current order. A move or drop is positioned where the item will sit. */
export function editOutcome(ids: readonly number[], titleOf: (id: number) => string, step: EditStep): EditOutcome {
  const { activeId, overId } = step;
  const next = overId != null && step.kind !== "cancelled" ? movedIds(ids, activeId, overId) : [...ids];
  const shows = step.kind === "moved" || step.kind === "dropped" ? next : ids;
  const changed = step.kind === "dropped" && next.some((id, i) => id !== ids[i]);
  return {
    vars: { title: titleOf(activeId), position: shows.indexOf(activeId) + 1, total: ids.length },
    order: changed ? next : null,
  };
}
