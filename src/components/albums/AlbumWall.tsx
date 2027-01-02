// -- Framework Imports --
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, RefObject } from "react";

// -- Library Imports --
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import type { Range } from "@tanstack/react-virtual";

// -- Component Imports --
import { AlbumCard } from "./AlbumCard";

// -- Utils Imports --
import { columnCount } from "../tracks/trackCardLayout";
import { anchorCard, COL_GAP, ROW_GAP, ROW_HEIGHT, TILE_WIDTH, withActiveRow } from "./albumWallLayout";
import { nextAlbumIndex } from "./albumWallNav";

// -- Type Imports --
import type { PlaylistAdd } from "../playlists/usePlaylistAdd";
import type { AlbumRow } from "../../types";

// -- Style Imports --
import styles from "./AlbumWall.module.css";

/**
 * The windowed cards of the album wall: only the card-rows near the view are mounted. The virtualizer
 * counts rows, but each card is placed on its own and keyed by album, so a reflow moves a card instead of
 * remounting it and its cover holds. When the column count changes, the scroll follows so the active card
 * stays where it is on screen. Mounted only with at least one album.
 */
export function AlbumWall({
  albums,
  scrollRef,
  selectedAlbumId,
  selected,
  landedId,
  organize,
  onOpen,
  onOpenFull,
  onToggleSelect,
  onExport,
  onAddToPlaylist,
}: {
  albums: AlbumRow[];
  scrollRef: RefObject<HTMLDivElement | null>;
  selectedAlbumId: number | null;
  selected: Set<number>;
  // The album a hand-off just landed on: centered, and again through every reflow while it is set.
  landedId: number | null;
  organize: boolean;
  onOpen: (albumId: number) => void;
  onOpenFull?: (albumId: number) => void;
  onToggleSelect: (albumId: number, mods: { meta: boolean; shift: boolean }) => void;
  onExport: (albumId: number) => void;
  onAddToPlaylist: (add: PlaylistAdd) => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The canvas padding above the wall.
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    setWidth(grid.clientWidth);
    setScrollMargin(grid.offsetTop);
    const observer = new ResizeObserver(() => setWidth(grid.clientWidth));
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const cols = columnCount(width, TILE_WIDTH, COL_GAP);

  // The wall is one tab stop: the active card holds tabIndex 0. A focus anywhere on a card, click
  // included, makes it active; the index clamps when the list shrinks.
  const [activeIndex, setActiveIndex] = useState(0);
  const active = Math.min(activeIndex, albums.length - 1);
  const activeRow = Math.floor(active / cols);

  const rangeExtractor = useCallback(
    (range: Range) => withActiveRow(defaultRangeExtractor(range), activeRow),
    [activeRow],
  );

  const virtualizer = useVirtualizer({
    count: Math.ceil(albums.length / cols),
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    rangeExtractor,
    scrollMargin,
    overscan: 3,
  });
  const rows = virtualizer.getVirtualItems();

  // A row is as tall as its tallest card: an album with no artist has one line less.
  useLayoutEffect(() => {
    const heights = new Map<number, number>();
    for (const cell of Array.from(gridRef.current?.children ?? []) as HTMLElement[]) {
      const row = Number(cell.dataset.row);
      heights.set(row, Math.max(heights.get(row) ?? 0, cell.offsetHeight));
    }
    for (const [row, height] of heights) virtualizer.resizeItem(row, height + ROW_GAP);
  });

  // Where the held card sits, noted after every render and scroll, read when the column count changes.
  const anchor = useRef<{ index: number; offset: number } | null>(null);
  const placedCols = useRef(cols);
  useLayoutEffect(() => {
    const view = scrollRef.current;
    if (!view || width === 0) return;
    if (placedCols.current !== cols) {
      placedCols.current = cols;
      const held = anchor.current;
      const row = held && virtualizer.measurementsCache[Math.floor(held.index / cols)];
      if (row) virtualizer.scrollToOffset(row.start - held.offset);
      return;
    }
    const note = () => {
      anchor.current = anchorCard(
        virtualizer.getVirtualItems(),
        view.scrollTop,
        view.scrollTop + view.clientHeight,
        active,
        cols,
      );
    };
    note();
    view.addEventListener("scroll", note, { passive: true });
    return () => view.removeEventListener("scroll", note);
  });

  // The drawer mounts a beat after a landing's open and narrows the wall, so a reflow centers again.
  const landedIndex = landedId == null ? -1 : albums.findIndex((album) => album.id === landedId);
  useEffect(() => {
    if (landedIndex < 0 || width === 0) return;
    virtualizer.scrollToIndex(Math.floor(landedIndex / cols), { align: "center" });
  }, [landedIndex, cols, width, virtualizer]);

  const handleFocus = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      const id = (event.target as HTMLElement).dataset.albumId;
      if (id == null) return;
      const index = albums.findIndex((album) => album.id === Number(id));
      if (index >= 0) setActiveIndex(index);
    },
    [albums],
  );

  // A key can move to a card that is not mounted: it mounts as the active one, then takes the focus.
  const focusActive = useRef(false);
  const focusCard = useCallback((albumId: number) => {
    const card = gridRef.current?.querySelector<HTMLElement>(`[data-album-id="${albumId}"]`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest" });
  }, []);
  useLayoutEffect(() => {
    if (!focusActive.current) return;
    focusActive.current = false;
    focusCard(albums[active].id);
  }, [active, albums, focusCard]);

  // Arrows, Home and End move between cards; Space picks while organizing and otherwise opens, like
  // Enter. Only the card itself counts, so keys inside its context menu pass through.
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (target.dataset.albumId == null) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === " " && organize) {
        event.preventDefault();
        onToggleSelect(Number(target.dataset.albumId), { meta: false, shift: false });
        return;
      }
      if (event.shiftKey) return;
      const next = nextAlbumIndex(active, albums.length, cols, event.key);
      if (next == null) return;
      event.preventDefault();
      if (next === active) {
        focusCard(albums[active].id);
        return;
      }
      focusActive.current = true;
      setActiveIndex(next);
    },
    [active, albums, cols, organize, onToggleSelect, focusCard],
  );

  // A click is the native activation of Space on keyup; when Space picks, the keyup must not also open.
  const handleKeyUp = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === " " && organize && (event.target as HTMLElement).dataset.albumId != null) {
        event.preventDefault();
      }
    },
    [organize],
  );

  return (
    <div
      className={styles.grid}
      ref={gridRef}
      style={{ height: virtualizer.getTotalSize() - ROW_GAP }}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
    >
      {width === 0
        ? null
        : rows.flatMap((row) =>
            albums.slice(row.index * cols, (row.index + 1) * cols).map((album, col) => (
              <div
                key={album.id}
                className={styles.cell}
                data-row={row.index}
                style={{ top: row.start - scrollMargin, left: col * (TILE_WIDTH + COL_GAP) }}
              >
                <AlbumCard
                  album={album}
                  tabIndex={row.index * cols + col === active ? 0 : -1}
                  selected={album.id === selectedAlbumId}
                  checked={selected.has(album.id)}
                  landed={album.id === landedId}
                  selecting={selected.size > 0}
                  onOpen={onOpen}
                  onOpenFull={onOpenFull}
                  onToggleSelect={onToggleSelect}
                  onExport={onExport}
                  onAddToPlaylist={onAddToPlaylist}
                />
              </div>
            )),
          )}
    </div>
  );
}
