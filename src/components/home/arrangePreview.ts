/*
 * The live drag preview for arrange. While a box is dragged the grid renders the order it would land in,
 * so the empty slot is where the drop goes. A reflow can carry another box under the cursor, so after
 * each step the preview holds until the drag travels a settle distance: no box swaps back and forth while
 * the pointer rests.
 */

// -- Unit Imports --
import { reorderLayout } from "./homeLayout";

// -- Type Imports --
import type { BoxSeed } from "./boxCatalog";

/** The drag travel, in px, a preview holds still for after it reorders. */
export const SETTLE_PX = 24;

export interface Point {
  x: number;
  y: number;
}

/** A preview step: the would-be order and the drag delta it was taken at. */
export interface PreviewStep {
  order: BoxSeed[];
  anchor: Point;
}

/**
 * The next preview when the drag is over `overId` at `delta`, or null when it holds: no target, the
 * dragged box itself, or still within the settle distance of the last step.
 */
export function followOver(
  order: BoxSeed[],
  activeId: string,
  overId: string | null,
  delta: Point,
  anchor: Point | null,
): PreviewStep | null {
  if (!overId || overId === activeId) return null;
  if (anchor && Math.hypot(delta.x - anchor.x, delta.y - anchor.y) < SETTLE_PX) return null;
  const next = reorderLayout(order, activeId, overId);
  if (next.every((box, i) => box.id === order[i].id)) return null;
  return { order: next, anchor: delta };
}

/**
 * The target id that makes reorderLayout reproduce the preview from the saved layout, or null when the
 * box ends where it started. The preview only ever moves the dragged box, so one move rebuilds it.
 */
export function commitTarget(layout: BoxSeed[], preview: BoxSeed[], activeId: string): string | null {
  const from = layout.findIndex((box) => box.id === activeId);
  const to = preview.findIndex((box) => box.id === activeId);
  if (from < 0 || to < 0 || from === to) return null;
  return layout[to].id;
}
