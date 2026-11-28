// -- Framework Imports --
import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent } from "react";

// -- Library Imports --
import { useVirtualizer } from "@tanstack/react-virtual";

// -- Component Imports --
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { LyricsTrackRow } from "./LyricsTrackRow";

// -- Type Imports --
import type { LyricsEntry } from "../../state/lyrics/listModel";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./LyricsTrackList.module.css";

const ROW_HEIGHT = 46;
// Rows a Page Up or Page Down moves over.
const PAGE = 8;

/** The text of an empty list: what is missing and where to look. */
export interface ListEmpty {
  title: string;
  line: string;
}

/**
 * The workspace's track list: a virtualized listbox. The selection follows the arrow keys, Home, End and
 * the page keys while the list holds focus, and a click selects; `onSelect` says which did it. The
 * selected row is kept on screen. `focusSeq` grows when a door lands on a track, which hands focus to the
 * list so the keys work at once.
 */
export function LyricsTrackList({
  rows,
  selectedId,
  dimmedId,
  preIndex,
  empty,
  focusSeq,
  onSelect,
}: {
  rows: readonly LyricsEntry[];
  selectedId: number | null;
  dimmedId: number | null;
  preIndex: boolean;
  empty: ListEmpty;
  focusSeq: number;
  onSelect: (id: number, via: "pointer" | "key") => void;
}) {
  const t = useT();
  const listId = useId();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => rows[index].id,
    overscan: 8,
  });

  const selectedIndex = rows.findIndex((r) => r.id === selectedId);
  useEffect(() => {
    if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
    // The virtualizer instance is stable; a move or a repeat door to the same track re-runs it.
  }, [selectedIndex, focusSeq]);

  useEffect(() => {
    if (focusSeq > 0) listRef.current?.focus({ preventScroll: true });
  }, [focusSeq]);

  const kindLabel = (kind: LyricsEntry["kind"]): string => {
    if (preIndex || kind == null) return "";
    if (kind === "synced") return t((d) => d.lyricsWorkspace.kindSynced);
    return kind === "plain" ? t((d) => d.lyricsWorkspace.kindPlain) : t((d) => d.lyricsWorkspace.kindNone);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const from = selectedIndex < 0 ? -1 : selectedIndex;
    let to: number;
    switch (event.key) {
      case "ArrowDown":
        to = from + 1;
        break;
      case "ArrowUp":
        to = from < 0 ? 0 : from - 1;
        break;
      case "PageDown":
        to = from + PAGE;
        break;
      case "PageUp":
        to = from < 0 ? 0 : from - PAGE;
        break;
      case "Home":
        to = 0;
        break;
      case "End":
        to = rows.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onSelect(rows[Math.min(Math.max(to, 0), rows.length - 1)].id, "key");
  };

  return (
    <ScrollArea className={styles.scroll} contentClassName={styles.inner} viewportRef={scrollRef}>
      {rows.length === 0 ? (
        <div className={styles.empty}>
          <b>{empty.title}</b>
          <span>{empty.line}</span>
        </div>
      ) : (
        <div
          ref={listRef}
          className={styles.list}
          style={{ height: virtualizer.getTotalSize() }}
          role="listbox"
          tabIndex={0}
          aria-label={t((d) => d.lyricsWorkspace.listLabel)}
          aria-activedescendant={selectedIndex >= 0 ? `${listId}-${selectedId}` : undefined}
          onKeyDown={onKeyDown}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const entry = rows[item.index];
            return (
              <LyricsTrackRow
                key={entry.id}
                id={`${listId}-${entry.id}`}
                entry={entry}
                kindLabel={kindLabel(entry.kind)}
                selected={entry.id === selectedId}
                dimmed={entry.id === dimmedId}
                style={{ transform: `translateY(${item.start}px)` }}
                onSelect={(id) => onSelect(id, "pointer")}
              />
            );
          })}
        </div>
      )}
    </ScrollArea>
  );
}
