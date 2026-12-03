// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

// -- Library Imports --
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Announcements, DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core";
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// -- Icon Imports --
import { X } from "lucide-react";

// -- Component Imports --
import { GoneTag, ItemCover } from "../items/ItemCover";
import { ScrollStrip } from "../items/ScrollStrip";

// -- Unit Imports --
import { itemLabel } from "../items/homeItem";
import { editOutcome } from "./editReorder";

// -- State Imports --
import { removePinnedItems } from "../../../state/pins/actions";
import { usePinsStore } from "../../../state/pins/store";

// -- Type Imports --
import type { EditStep } from "./editReorder";
import type { PinEntry } from "./pinItems";
import type { PinRow } from "../../../types";
import type { Translate } from "../../../i18n";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinEditStrip.module.css";

/** How long a drop or cancel line stays in the head before the hint returns. */
const NOTE_MS = 2500;

/** One item's face: the cover over its title and artist. */
function Face({ entry }: { entry: PinEntry }) {
  const { item } = entry;
  return (
    <>
      <ItemCover item={item} variant="tile" disc={false} />
      <span className={styles.meta}>
        <span className={styles.title}>{item.title}</span>
        <span className={styles.sub}>
          {item.gone ? <GoneTag /> : null}
          {item.artist}
        </span>
      </span>
    </>
  );
}

/** One sortable item: a remove button beside a grab button that carries the drag and the keyboard lift. */
function EditItem({ entry, box, t }: { entry: PinEntry; box: string; t: Translate }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.row.id,
  });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  const { item } = entry;
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={styles.item}
      data-dragging={isDragging ? "" : undefined}
      data-gone={item.gone ? "" : undefined}
    >
      <button
        type="button"
        className={styles.remove}
        aria-label={t((d) => d.home.pinned.removeLabel, { title: item.title })}
        onClick={() => void removePinnedItems(box, item.title, [entry.row.id])}
      >
        <X size={12} strokeWidth={2.2} aria-hidden="true" />
      </button>
      <button
        type="button"
        ref={setActivatorNodeRef}
        className={styles.grab}
        {...attributes}
        {...listeners}
        aria-label={itemLabel(item, t)}
      >
        <Face entry={entry} />
      </button>
    </div>
  );
}

/**
 * Edit items: every item in one sideways strip, each with a remove button and a grab button. Pointer
 * drag and the keyboard (Space lifts, arrows move, Space drops, Escape cancels) both ride @dnd-kit, and
 * each step is reported through `onNote` so the head can say where the item is. A drop writes the new
 * order at once and rolls back through a reload if the write fails.
 */
export function PinEditStrip({
  pin,
  entries,
  onNote,
}: {
  pin: PinRow;
  entries: PinEntry[];
  onNote: (text: string | null) => void;
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [activeId, setActiveId] = useState<number | null>(null);
  const clear = useRef<number | null>(null);
  useEffect(() => () => {
    if (clear.current != null) window.clearTimeout(clear.current);
  }, []);

  const ids = entries.map((entry) => entry.row.id);
  const titleOf = (id: number) => entries.find((entry) => entry.row.id === id)?.item.title ?? "";

  // One outcome per step: its line, for the head and the live region alike, and the order a drop leaves.
  const step = (kind: EditStep["kind"], activeId: unknown, overId: unknown = null) => {
    const outcome = editOutcome(ids, titleOf, { kind, activeId: activeId as number, overId: overId as number | null });
    return { line: t((d) => d.home.pinned[kind], outcome.vars), order: outcome.order };
  };
  const say = (text: string, final: boolean) => {
    if (clear.current != null) window.clearTimeout(clear.current);
    onNote(text);
    if (final) clear.current = window.setTimeout(() => onNote(null), NOTE_MS);
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) => step("lifted", active.id).line,
    onDragOver: ({ active, over }) => (over ? step("moved", active.id, over.id).line : undefined),
    onDragEnd: ({ active, over }) => step("dropped", active.id, over?.id).line,
    onDragCancel: ({ active }) => step("cancelled", active.id).line,
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    setActiveId(active.id as number);
    say(step("lifted", active.id).line, false);
  };
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (over) say(step("moved", active.id, over.id).line, false);
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    const done = step("dropped", active.id, over?.id);
    if (done.order) usePinsStore.getState().reorder(pin.id, done.order);
    say(done.line, true);
  };
  const onDragCancel = () => {
    if (activeId != null) say(step("cancelled", activeId).line, true);
    setActiveId(null);
  };

  const lifted = entries.find((entry) => entry.row.id === activeId);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t((d) => d.home.pinned.editHint) },
      }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
        <ScrollStrip>
          {entries.map((entry) => (
            <EditItem key={entry.item.key} entry={entry} box={pin.label} t={t} />
          ))}
        </ScrollStrip>
      </SortableContext>
      <DragOverlay>
        {lifted ? (
          <div className={`${styles.item} ${styles.lifted}`} aria-hidden="true">
            <Face entry={lifted} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
