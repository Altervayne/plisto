/*
 * The arrange drag state: the lifted box and the live preview order the grid renders while it moves. The
 * preview follows the drag target on every move, the drop commits it as one reorder, and a cancel (or
 * Escape) drops it so the saved order shows again.
 */

// -- Framework Imports --
import { useRef, useState } from "react";

// -- Library Imports --
import type { DragEndEvent, DragMoveEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core";

// -- Unit Imports --
import { commitTarget, followOver } from "./arrangePreview";

// -- Type Imports --
import type { BoxSeed } from "./boxCatalog";
import type { Point } from "./arrangePreview";

export interface ArrangeDrag {
  /** The order to render: the preview while a box is lifted, the saved layout otherwise. */
  order: BoxSeed[];
  activeId: string | null;
  onDragStart: (event: DragStartEvent) => void;
  onDragOver: (event: DragOverEvent) => void;
  onDragMove: (event: DragMoveEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
}

export function useArrangeDrag(
  layout: BoxSeed[],
  reorder: (fromId: string, toId: string) => void,
): ArrangeDrag {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [preview, setPreview] = useState<BoxSeed[] | null>(null);
  // Mirrors of the preview and its last step, read by handlers that fire faster than a render.
  const previewRef = useRef<BoxSeed[] | null>(null);
  const anchorRef = useRef<Point | null>(null);

  const showPreview = (next: BoxSeed[] | null) => {
    previewRef.current = next;
    setPreview(next);
  };

  const clear = () => {
    setActiveId(null);
    showPreview(null);
    anchorRef.current = null;
  };

  // Over and move share one path: over fires on a target change, move keeps the settle hold moving.
  const follow = ({ active, over, delta }: DragMoveEvent | DragOverEvent) => {
    const order = previewRef.current ?? layout;
    const step = followOver(order, String(active.id), over ? String(over.id) : null, delta, anchorRef.current);
    if (!step) return;
    anchorRef.current = step.anchor;
    showPreview(step.order);
  };

  return {
    order: preview ?? layout,
    activeId,
    onDragStart: ({ active }) => {
      setActiveId(String(active.id));
      showPreview(layout);
    },
    onDragOver: follow,
    onDragMove: follow,
    onDragEnd: ({ active }) => {
      const target = previewRef.current ? commitTarget(layout, previewRef.current, String(active.id)) : null;
      if (target) reorder(String(active.id), target);
      clear();
    },
    onDragCancel: clear,
  };
}
