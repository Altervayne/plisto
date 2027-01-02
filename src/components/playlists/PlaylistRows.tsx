// -- Framework Imports --
import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, ReactNode, RefObject } from "react";

// -- Library Imports --
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import type { Range } from "@tanstack/react-virtual";

// -- Utils Imports --
import { withHeldRows } from "./heldRows";

// -- Type Imports --
import type { PlaylistEntry } from "./playlistExpand";

// -- Style Imports --
import styles from "./PlaylistTrackList.module.css";

// Seed heights, corrected as each row is measured.
const TRACK_HEIGHT = 56;
const ALBUM_HEIGHT = 62;

// The height the first render fills, before the scroll surface is known.
const FIRST_VIEW = { width: 0, height: 1000 };

type RenderRow = (entry: PlaylistEntry, index: number) => ReactNode;

// Holds a mounted row still while the window around it moves.
const Row = memo(function Row({
  entry,
  index,
  renderRow,
}: {
  entry: PlaylistEntry;
  index: number;
  renderRow: RenderRow;
}) {
  return renderRow(entry, index);
});

/**
 * The windowed rows of a playlist: only those near the view are mounted, measured as they show, since an
 * unfolded album is far taller than a track. The dragged row and the one holding the keyboard focus stay
 * mounted wherever the scroll goes. Scroll state lives here, so scrolling never re-renders the list around
 * the rows.
 */
export function PlaylistRows({
  entries,
  scrollRef,
  draggedId,
  renderRow,
}: {
  entries: PlaylistEntry[];
  // The page's scroll surface: the header scrolls with the rows.
  scrollRef: RefObject<HTMLDivElement | null>;
  draggedId: number | null;
  // Steady between renders of the list around the rows: each mounted row follows it.
  renderRow: RenderRow;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [focusedId, setFocusedId] = useState<number | null>(null);

  // How far down the page the rows start. The surface attaches after this first commits, so the state
  // both measures and brings the virtualizer its scroller; the header above can grow at any time.
  const [attached, setAttached] = useState(false);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => setAttached(true), []);
  useLayoutEffect(() => {
    const view = scrollRef.current;
    const list = listRef.current;
    if (!attached || !view || !list) return;
    const measure = () =>
      setScrollMargin(
        Math.round(list.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop),
      );
    measure();
    const observer = new ResizeObserver(measure);
    if (view.firstElementChild) observer.observe(view.firstElementChild);
    return () => observer.disconnect();
  }, [attached, scrollRef]);

  const rangeExtractor = useCallback(
    (range: Range) =>
      withHeldRows(
        defaultRangeExtractor(range),
        [draggedId, focusedId].map((id) => (id == null ? -1 : entries.findIndex((entry) => entry.id === id))),
      ),
    [draggedId, focusedId, entries],
  );

  const getItemKey = useCallback((index: number) => entries[index].id, [entries]);

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (entries[index].kind === "album" ? ALBUM_HEIGHT : TRACK_HEIGHT),
    getItemKey,
    rangeExtractor,
    initialRect: FIRST_VIEW,
    scrollMargin,
    overscan: 8,
  });
  // Only a row wholly above the view moves the scroll when its height changes: one under the pointer grows
  // on hover and unfolds on a click, in place.
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
    item.end <= (instance.scrollOffset ?? 0);

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-slot]");
    if (row && listRef.current?.contains(row)) setFocusedId(Number(row.dataset.slot));
  };

  return (
    <div
      ref={listRef}
      className={styles.list}
      style={{ height: virtualizer.getTotalSize() }}
      onFocus={handleFocus}
      onBlur={() => setFocusedId(null)}
    >
      {virtualizer.getVirtualItems().map((item) => (
        <div
          key={item.key}
          ref={virtualizer.measureElement}
          className={styles.slot}
          data-index={item.index}
          data-slot={entries[item.index].id}
          style={{ top: item.start - scrollMargin }}
        >
          <Row entry={entries[item.index]} index={item.index} renderRow={renderRow} />
        </div>
      ))}
    </div>
  );
}
