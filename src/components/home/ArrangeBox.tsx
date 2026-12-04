// -- Framework Imports --
import { useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";

// -- Library Imports --
import { useSortable } from "@dnd-kit/sortable";

// -- Icon Imports --
import { Pencil, X } from "lucide-react";

// -- Component Imports --
import { LayoutSwitch } from "./LayoutSwitch";
import { PinRename } from "./pinned/PinRename";

// -- Registry Imports --
import { BOX_COMPONENTS } from "./boxRegistry";
import { BOX_CATALOG, SIZE_SPAN } from "./boxCatalog";
import { BOX_LABEL } from "./boxLabels";

// -- Unit Imports --
import { nearestAllowedSize } from "./homeLayout";
import { drawnLayout } from "./items/itemFit";
import { pointerListeners, reorderStep } from "./arrangeKeys";
import { pinIdOf } from "./pinned/reconcile";

// -- State Imports --
import { usePin, usePinsStore } from "../../state/pins/store";

// -- Type Imports --
import type { BoxSeed, BoxSize, LayoutKind } from "./boxCatalog";
import type { NavTarget } from "../shell/navVisibility";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./ArrangeBox.module.css";

/** The live grid metrics a drag-resize reads its target cells against. */
export interface GridMetrics {
  cols: number;
  cellWidth: number;
  rowHeight: number;
  gap: number;
}

interface ArrangeBoxProps {
  seed: BoxSeed;
  layout: BoxSeed[];
  metrics: GridMetrics;
  onNavigate: (target: NavTarget) => void;
  reorder: (fromId: string, toId: string) => void;
  resize: (id: string, size: BoxSize) => void;
  cycle: (id: string) => void;
  remove: (id: string) => void;
  switchLayout: (id: string, kind: LayoutKind) => void;
  /** The box the picker just added, ringed until the next arrange gesture. */
  fresh: boolean;
}

/** The pixel span a footprint of `count` cells covers, cells parted by the gap. */
function footprint(count: number, cell: number, gap: number): number {
  return count * cell + (count - 1) * gap;
}

/**
 * A box lifted into an object for arrange: it carries the surface and shadow, a whole-box drag surface
 * for reorder, a corner grip and a size chip for resize, and a remove control. The box's own content
 * stays inert under a pointer-events veil, so no box learns about arrange. A box with layouts carries the
 * layout switch at its foot. Drag
 * reorder rides @dnd-kit's pointer sensor, the same one the queue uses; the grip rides pointer capture
 * so it tracks past the box edge, and its pointerdown stops the sort from arming.
 */
export function ArrangeBox({
  seed,
  layout,
  metrics,
  onNavigate,
  reorder,
  resize,
  cycle,
  remove,
  switchLayout,
  fresh,
}: ArrangeBoxProps) {
  const t = useT();
  const Box = BOX_COMPONENTS[seed.type];
  const outerRef = useRef<HTMLDivElement | null>(null);
  // The origin the grip measures against, and whether a grip drag is live so a stray move is ignored.
  const originRef = useRef({ left: 0, top: 0 });
  const grippingRef = useRef(false);
  const [ghost, setGhost] = useState<BoxSize | null>(null);
  const layouts = BOX_CATALOG[seed.type].layouts;
  // A pinned box is named by its row: its own name labels it, and a rename disc sits beside remove.
  const pinId = pinIdOf(seed.id);
  const pin = usePin(pinId);
  const [renaming, setRenaming] = useState(false);

  // No transform off useSortable: the boxes are variable-span, so a scale/translate would size a card to
  // whatever slot it slides through. The grid itself reflows in real order, and the DragOverlay carries
  // the moving copy; this hook only feeds the node, collisions, and the lifted source state.
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useSortable({ id: seed.id });

  const span = SIZE_SPAN[seed.size];
  // Clamp the footprint to the live grid, matching the rest render: a box loses one row per column it
  // cannot get, so it folds to a shorter tile rather than a tower and never jumps size between modes.
  const displayCols = Math.min(span.cols, metrics.cols);
  const colDeficit = Math.max(0, span.cols - displayCols);
  const displayRows = Math.max(1, span.rows - colDeficit);
  const cell: CSSProperties = {
    gridColumn: `span ${displayCols}`,
    gridRow: `span ${displayRows}`,
  };

  const resizing = ghost != null;

  // -- Keyboard reorder: Ctrl+Arrow slides the focused box one slot along the array --
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = reorderStep(event.key, event.ctrlKey);
    if (!step) return;
    event.preventDefault();
    const index = layout.findIndex((box) => box.id === seed.id);
    const target = layout[index + step];
    if (target) reorder(seed.id, target.id);
  };

  // -- Resize grip: read the pointer against the live cell metrics, snap to an allowed size --
  const onGripMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!grippingRef.current) return;
    const { cols, cellWidth, rowHeight, gap } = metrics;
    const width = event.clientX - originRef.current.left;
    const height = event.clientY - originRef.current.top;
    // Round the covered pixels to whole cells, capped to the live column count so a snap never asks for
    // more columns than the grid shows.
    const wantCols = Math.min(cols, Math.max(1, Math.round((width + gap) / (cellWidth + gap))));
    const wantRows = Math.max(1, Math.round((height + gap) / (rowHeight + gap)));
    setGhost(nearestAllowedSize(seed.type, wantCols, wantRows));
  };

  const onGripDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = outerRef.current?.getBoundingClientRect();
    if (rect) originRef.current = { left: rect.left, top: rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
    grippingRef.current = true;
    setGhost(seed.size);
  };

  const onGripUp = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.releasePointerCapture(event.pointerId);
    grippingRef.current = false;
    if (ghost && ghost !== seed.size) resize(seed.id, ghost);
    setGhost(null);
  };

  const allowedCount = BOX_CATALOG[seed.type].allowedSizes.length;

  return (
    <div
      ref={(node) => {
        outerRef.current = node;
        setNodeRef(node);
        setActivatorNodeRef(node);
      }}
      className={styles.box}
      style={cell}
      {...attributes}
      {...pointerListeners(listeners)}
      data-dragging={isDragging ? "" : undefined}
      data-fresh={fresh && !isDragging ? "" : undefined}
      data-active={resizing ? "" : undefined}
      tabIndex={0}
      role="group"
      aria-label={pin?.label ?? t(BOX_LABEL[seed.type])}
      onKeyDown={onKeyDown}
    >
      <div className={styles.content} aria-hidden="true">
        <Box onNavigate={onNavigate} box={seed} configure={() => {}} remove={() => {}} />
      </div>

      {resizing ? (
        <div
          className={styles.footprint}
          style={{
            width: footprint(SIZE_SPAN[ghost].cols, metrics.cellWidth, metrics.gap),
            height: footprint(SIZE_SPAN[ghost].rows, metrics.rowHeight, metrics.gap),
          }}
        />
      ) : null}

      {renaming && pin ? (
        // The content above is inert, so the name field sits over its head. A press in it never arms the drag.
        <div className={styles.renameBar} onPointerDown={(event) => event.stopPropagation()}>
          <PinRename
            label={pin.label}
            onCommit={(name) => {
              setRenaming(false);
              void usePinsStore.getState().rename(pin.id, name).catch(() => usePinsStore.getState().load());
            }}
            onCancel={() => setRenaming(false)}
          />
        </div>
      ) : null}

      <div className={styles.controls}>
        {pin ? (
          <button
            type="button"
            className={`${styles.remove} ${styles.rename}`}
            aria-label={t((d) => d.home.pinned.rename)}
            onClick={() => setRenaming(true)}
          >
            <Pencil size={12} strokeWidth={2.2} />
          </button>
        ) : null}
        <button
          type="button"
          className={styles.remove}
          aria-label={t((d) => d.home.removeBox)}
          onClick={() => remove(seed.id)}
        >
          <X size={13} strokeWidth={2.4} />
        </button>
      </div>

      {layouts ? (
        <LayoutSwitch
          offered={layouts}
          on={drawnLayout(seed.type, seed.layout)}
          oneRow={SIZE_SPAN[seed.size].rows === 1}
          onSwitch={(kind) => switchLayout(seed.id, kind)}
        />
      ) : null}

      {allowedCount > 1 ? (
        <div className={styles.sizing}>
          <button
            type="button"
            className={styles.sizeChip}
            aria-label={t((d) => d.home.resize)}
            onClick={() => cycle(seed.id)}
          >
            {seed.size}
          </button>
          <button
            type="button"
            className={styles.grip}
            aria-label={t((d) => d.home.resize)}
            onPointerDown={onGripDown}
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            draggable={false}
          />
        </div>
      ) : null}
    </div>
  );
}
