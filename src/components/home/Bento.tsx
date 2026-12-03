// -- Framework Imports --
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

// -- Library Imports --
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";

// -- Icon Imports --
import { Plus } from "lucide-react";

// -- Component Imports --
import { ArrangeBox } from "./ArrangeBox";
import { BoxPickerSheet } from "./picker/BoxPickerSheet";

// -- Registry Imports --
import { BOX_COMPONENTS } from "./boxRegistry";
import { SIZE_SPAN } from "./boxCatalog";

// -- Unit Imports --
import { BASE_COL, GAP, ROW_H, gridColumns } from "./bentoGrid";
import { returnFocus } from "./picker/pickerModel";

// -- Type Imports --
import type { BoxConfig, BoxSeed, BoxSize, BoxType, LayoutKind } from "./boxCatalog";
import type { BoxInit } from "./homeLayout";
import type { NavTarget } from "../shell/navVisibility";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./Bento.module.css";

interface BentoProps {
  layout: BoxSeed[];
  arranging: boolean;
  onNavigate: (target: NavTarget) => void;
  reorder: (fromId: string, toId: string) => void;
  resize: (id: string, size: BoxSize) => void;
  cycle: (id: string) => void;
  remove: (id: string) => void;
  switchLayout: (id: string, kind: LayoutKind) => void;
  add: (type: BoxType, init?: BoxInit) => string | null;
  configure: (id: string, config: BoxConfig) => void;
}

/**
 * The responsive span grid for the landing's boxes. It measures its own content width to fix the column
 * count and the live cell width, then lays each box across the columns and rows its size names, capped
 * so a wide box never spills a narrow grid. Each box is a surfaced card, so the grid reads as distinct
 * tiles; in arrange each lifts into a movable object and a trailing tile adds a new box.
 */
export function Bento({
  layout,
  arranging,
  onNavigate,
  reorder,
  resize,
  cycle,
  remove,
  switchLayout,
  add,
  configure,
}: BentoProps) {
  const t = useT();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [cols, setCols] = useState(1);
  const [cellWidth, setCellWidth] = useState(BASE_COL);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // The box the picker just added, ringed until the next arrange gesture.
  const [freshId, setFreshId] = useState<string | null>(null);
  const ghostRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const fit = gridColumns(grid.clientWidth);
      setCols(fit.cols);
      setCellWidth(fit.cellWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  // A few px of travel arms a drag; the keyboard sensor drives the accessible reorder.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // The overlay renders the lifted box, so track it from the start.
  const onDragStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    setFreshId(null);
  };
  const clearDrag = () => {
    setActiveId(null);
    setOverId(null);
  };

  // Outline the box the drop will land before. Visual only: an outline never shifts the grid, so the
  // over target stays put and the drag can't loop.
  const onDragOver = ({ active, over }: DragOverEvent) => {
    setOverId(over && over.id !== active.id ? String(over.id) : null);
  };

  // Commit the move once, on drop: reorderLayout slots the box before the target. The grid holds still
  // through the drag and reflows only here, so the over target never shifts under the cursor mid-drag -
  // the reorder-render-reorder loop that a live reflow would spin.
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) reorder(String(active.id), String(over.id));
    clearDrag();
  };

  // Leaving arrange drops the picker and any lifted box, so re-entering starts clean.
  useEffect(() => {
    if (!arranging) {
      setPickerOpen(false);
      setActiveId(null);
      setOverId(null);
      setFreshId(null);
    }
  }, [arranging]);

  const activeSeed = activeId ? layout.find((seed) => seed.id === activeId) : undefined;
  const ActiveBox = activeSeed ? BOX_COMPONENTS[activeSeed.type] : null;

  return (
    <div
      ref={gridRef}
      className={styles.grid}
      style={{ "--home-cols": cols } as CSSProperties}
    >
      {arranging
        ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              // Measure droppables live: the reflow re-places boxes mid-drag, so a start snapshot would
              // resolve collisions against stale cells.
              measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDragEnd={onDragEnd}
              onDragCancel={clearDrag}
            >
              <SortableContext items={layout.map((s) => s.id)} strategy={rectSortingStrategy}>
                {layout.map((seed) => (
                  <ArrangeBox
                    key={seed.id}
                    seed={seed}
                    layout={layout}
                    metrics={{ cols, cellWidth, rowHeight: ROW_H, gap: GAP }}
                    onNavigate={onNavigate}
                    reorder={reorder}
                    resize={resize}
                    cycle={cycle}
                    remove={remove}
                    switchLayout={switchLayout}
                    // The just-added box wears the same ring as a drop target.
                    isDropTarget={overId === seed.id || freshId === seed.id}
                  />
                ))}
              </SortableContext>

              {/* The lifted copy that tracks the cursor at the box's true size, no scaling. It is an inert
                  snapshot: the card chrome and the box content, none of the arrange controls. */}
              <DragOverlay>
                {ActiveBox && activeSeed ? (
                  <div className={styles.overlayCard}>
                    <div className={styles.overlayContent} aria-hidden="true">
                      <ActiveBox
                        onNavigate={onNavigate}
                        box={activeSeed}
                        configure={() => {}}
                        remove={() => {}}
                      />
                    </div>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          )
        : layout.map((seed) => {
            const Box = BOX_COMPONENTS[seed.type];
            const span = SIZE_SPAN[seed.size];
            // Clamp the footprint to the live grid: a box loses one row per column it cannot get, so a
            // wide box on a narrow grid folds to a shorter tile rather than a tower. Never below one cell.
            const displayCols = Math.min(span.cols, cols);
            const colDeficit = Math.max(0, span.cols - displayCols);
            const displayRows = Math.max(1, span.rows - colDeficit);
            const cell: CSSProperties = {
              gridColumn: `span ${displayCols}`,
              gridRow: `span ${displayRows}`,
            };
            return (
              <div key={seed.id} className={styles.cell} style={cell}>
                <Box
                  onNavigate={onNavigate}
                  box={seed}
                  configure={(config) => configure(seed.id, config)}
                  remove={() => remove(seed.id)}
                />
              </div>
            );
          })}

      {arranging ? (
        <div className={styles.ghostCell}>
          <button
            ref={ghostRef}
            type="button"
            className={styles.ghost}
            onClick={() => {
              setFreshId(null);
              setPickerOpen(true);
            }}
          >
            <Plus size={15} strokeWidth={2.2} />
            {t((d) => d.home.addBox)}
          </button>
          {pickerOpen ? (
            <BoxPickerSheet
              layout={layout}
              cellWidth={cellWidth}
              onAdd={(type, init) => setFreshId(add(type, init))}
              onClose={() => {
                setPickerOpen(false);
                returnFocus(ghostRef.current);
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
