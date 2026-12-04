// -- Framework Imports --
import { useEffect, useId } from "react";
import type { Ref, RefObject } from "react";

// -- Component Imports --
import { Kbd } from "./Kbd";

// -- Utils Imports --
import { keepInView } from "./keepInView";
import { isGapLine, stampLabel } from "../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { TimingRow } from "../../../state/lyrics/timing";
import type { Restamp } from "./restamp";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./TimingList.module.css";

/**
 * Timing mode's lines, one option each, the line to stamp next highlighted as the active option. Focus
 * stays on the list itself, which a click on a line also lands on, so its keys reach the editor. A stamp
 * shows as the file's time minus the offset, as the gutter in Text mode does. An empty timed line is an
 * instrumental gap, and a stanza break is space before its first line. A line's end shows after its text.
 */
export function TimingList({
  rows,
  at,
  offsetMs,
  listRef,
  scrollRef,
  restamp,
  onPick,
}: {
  rows: readonly TimingRow[];
  at: number;
  offsetMs: number;
  listRef: Ref<HTMLDivElement>;
  /** The scroll viewport the list sits in, the only element its active option scrolls. */
  scrollRef: RefObject<HTMLDivElement | null>;
  /** The last restamp: its row shows the old time struck through and flashes its stamp. */
  restamp?: Pick<Restamp, "row" | "wasMs" | "seq"> | null;
  onPick: (index: number) => void;
}) {
  const t = useT();
  const base = useId();
  const optionId = (i: number) => `${base}-${i}`;

  useEffect(() => {
    keepInView(scrollRef.current, document.getElementById(optionId(at)));
  }, [at, rows.length]);

  return (
    <div
      ref={listRef}
      className={styles.list}
      role="listbox"
      tabIndex={0}
      data-timing-scope=""
      aria-label={t((d) => d.lyricsEditor.timingListLabel)}
      aria-activedescendant={at < rows.length ? optionId(at) : undefined}
    >
      {rows.map(({ row, line, breakBefore, end }, i) => {
        const next = i === at;
        const redone = restamp != null && restamp.row === row && line.stamps[0] != null ? restamp : null;
        const stamp = line.stamps[0];
        const gap = isGapLine(line);
        const cls = [
          styles.row,
          next ? styles.next : stamp == null || i > at ? styles.todo : "",
          gap ? styles.gap : "",
          breakBefore ? styles.stanza : "",
        ].join(" ");
        return (
          <div
            key={i}
            id={optionId(i)}
            className={cls}
            role="option"
            aria-selected={next}
            onClick={() => onPick(i)}
          >
            <span key={redone?.seq} className={redone ? `${styles.stamp} ${styles.flash}` : styles.stamp}>
              {stamp == null ? (
                <>
                  <span aria-hidden="true">--:--.--</span>
                  <span className={styles.srOnly}>{t((d) => d.lyricsEditor.noTimeYet)}</span>
                </>
              ) : (
                `[${stampLabel(stamp - offsetMs)}]`
              )}
              {redone ? <s className={styles.was}>{stampLabel(redone.wasMs)}</s> : null}
            </span>
            <span className={styles.text} dir="auto">
              {gap ? t((d) => d.lyricsEditor.gap) : line.text}
            </span>
            {end ? (
              <span className={styles.end}>
                {t((d) => d.lyricsEditor.lineEnds, { time: stampLabel(end.ms - offsetMs) })}
              </span>
            ) : null}
            {next ? (
              <span className={styles.hint} aria-hidden="true">
                <Kbd>{t((d) => d.lyricsEditor.keyEnter)}</Kbd>
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
