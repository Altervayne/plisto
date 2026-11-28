// -- Framework Imports --
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, WheelEvent } from "react";

// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { BackToLine } from "./BackToLine";

// -- Hook Imports --
import { usePrefersReducedMotion } from "../../../hooks/usePrefersReducedMotion";

// -- State Imports --
import { usePlayerActions } from "../../../state/player/store";
import { buildTimeline } from "../../../state/player/lyricsTimeline";
import { useLyricsLine } from "../../../state/player/useLyricsLine";

// -- Type Imports --
import type { LyricsDoc } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsLines.module.css";

// Where the followed line rests, as a share of the visible height from the top.
const FOLLOW_AT = 0.38;
// A seek lands just inside the line, so a position reported on the boundary still reads as that line.
const SEEK_LEAD_MS = 10;

/**
 * Synced lyrics as a list that follows playback. The current line reads at full ink and carries
 * `aria-current`; nothing is announced as lines change. A click or Enter on a timed line seeks to it.
 * A wheel, a scrollbar drag or keyboard focus in the list pauses the follow, so it never fights the user,
 * and "Back to the current line" resumes it. With reduced motion the follow jumps and lines change with
 * no fade. The list has one tab stop; the arrows, Home and End move between timed lines.
 */
export function LyricsLines({ doc }: { doc: LyricsDoc }) {
  const t = useT();
  const actions = usePlayerActions();
  const reduced = usePrefersReducedMotion();
  const timeline = useMemo(() => buildTimeline(doc), [doc]);
  const current = useLyricsLine(timeline);
  const [follow, setFollow] = useState(true);
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const listRef = useRef<HTMLOListElement | null>(null);
  // The first follow jumps into place; later ones glide.
  const placed = useRef(false);
  // Set while focus moves to a line by pointer or by the resume, which must not pause the follow.
  const quietFocus = useRef(false);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!follow || !viewport) return;
    const el = current >= 0 ? rowRefs.current[current] : null;
    let top = 0;
    if (el) {
      const offset = el.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      top = viewport.scrollTop + offset - viewport.clientHeight * FOLLOW_AT;
    }
    viewport.scrollTo({ top: Math.max(0, top), behavior: reduced || !placed.current ? "auto" : "smooth" });
    placed.current = true;
  }, [current, follow, reduced]);

  const { rows, timedRows } = timeline;
  const tabStop = focusRow ?? (current >= 0 ? current : (timedRows[0] ?? -1));

  const seek = useCallback(
    (row: number) => {
      const timeMs = timeline.rows[row]?.timeMs;
      if (timeMs == null) return;
      quietFocus.current = false;
      actions.seek(Math.max(0, timeMs + SEEK_LEAD_MS) / 1000);
      setFollow(true);
    },
    [timeline, actions],
  );

  const onRowFocus = useCallback((row: number) => {
    setFocusRow(row);
    if (quietFocus.current) quietFocus.current = false;
    else setFollow(false);
  }, []);

  // Focus lands on pointerdown, before the release; a press that ends anywhere without focusing clears the
  // flag, so a later keyboard focus still pauses.
  const onRowPointerDown = useCallback(() => {
    quietFocus.current = true;
    const clear = () => {
      quietFocus.current = false;
      window.removeEventListener("pointerup", clear, true);
      window.removeEventListener("pointercancel", clear, true);
    };
    window.addEventListener("pointerup", clear, true);
    window.addEventListener("pointercancel", clear, true);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLOListElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key === "Enter") {
      e.preventDefault();
      seek(tabStop);
      return;
    }
    const at = timedRows.indexOf(tabStop);
    let to: number | undefined;
    if (e.key === "ArrowDown") to = timedRows[Math.min(at + 1, timedRows.length - 1)];
    else if (e.key === "ArrowUp") to = timedRows[Math.max(at - 1, 0)];
    else if (e.key === "Home") to = timedRows[0];
    else if (e.key === "End") to = timedRows[timedRows.length - 1];
    else return;
    e.preventDefault();
    if (to != null) rowRefs.current[to]?.focus();
  };

  // A wheel pauses only when the list can scroll that way; one at an end moves nothing.
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (!viewport || e.deltaY === 0) return;
    const canScroll =
      e.deltaY < 0
        ? viewport.scrollTop > 0
        : viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1;
    if (canScroll) setFollow(false);
  };

  // A press on the scrollbar, which sits outside the list, is a manual scroll.
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!listRef.current?.contains(e.target as Node)) setFollow(false);
  };

  const resume = () => {
    setFollow(true);
    const target = rowRefs.current[current >= 0 ? current : tabStop];
    if (target) {
      quietFocus.current = true;
      target.focus({ preventScroll: true });
    }
  };

  return (
    <div className={styles.lines} onWheel={onWheel} onPointerDown={onPointerDown}>
      <ScrollArea className={styles.scroll} viewportRef={viewportRef} edgeFade>
        <ol
          ref={listRef}
          className={styles.list}
          aria-label={t((d) => d.player.lyrics.listLabel)}
          onKeyDown={onKeyDown}
        >
          {rows.map((row, i) => (
            <LyricLine
              key={row.key}
              row={i}
              text={row.text}
              timed={row.timeMs != null}
              gap={row.gap}
              place={i === current ? "now" : i < current ? "past" : "ahead"}
              tabbable={i === tabStop}
              gapLabel={t((d) => d.player.lyrics.instrumental)}
              refs={rowRefs}
              onSeek={seek}
              onFocus={onRowFocus}
              onPointerDown={onRowPointerDown}
            />
          ))}
        </ol>
      </ScrollArea>
      {follow ? null : <BackToLine onClick={resume} />}
    </div>
  );
}

/**
 * One line, memoised so a line change re-renders only the rows whose place changed. An untimed line is
 * text alone: no seek, no tab stop. A gap shows three dots and reads as "Instrumental".
 */
const LyricLine = memo(function LyricLine({
  row,
  text,
  timed,
  gap,
  place,
  tabbable,
  gapLabel,
  refs,
  onSeek,
  onFocus,
  onPointerDown,
}: {
  row: number;
  text: string;
  timed: boolean;
  gap: boolean;
  place: "past" | "now" | "ahead";
  tabbable: boolean;
  gapLabel: string;
  refs: { current: Array<HTMLLIElement | null> };
  onSeek: (row: number) => void;
  onFocus: (row: number) => void;
  onPointerDown: () => void;
}) {
  const className = [
    styles.line,
    timed ? styles.timed : "",
    gap ? styles.gap : "",
    place === "now" ? styles.now : "",
    place === "past" ? styles.past : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li
      ref={(el) => {
        refs.current[row] = el;
      }}
      className={className}
      dir="auto"
      aria-current={place === "now" ? "true" : undefined}
      aria-label={gap ? gapLabel : undefined}
      tabIndex={timed ? (tabbable ? 0 : -1) : undefined}
      onClick={timed ? () => onSeek(row) : undefined}
      onFocus={timed ? () => onFocus(row) : undefined}
      onPointerDown={timed ? onPointerDown : undefined}
    >
      {gap ? (
        <>
          <i aria-hidden="true" />
          <i aria-hidden="true" />
          <i aria-hidden="true" />
        </>
      ) : (
        text
      )}
    </li>
  );
});
