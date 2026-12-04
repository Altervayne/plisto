// -- Framework Imports --
import { useEffect, useId } from "react";
import type { Ref, RefObject } from "react";

// -- Icon Imports --
import { AudioLines } from "lucide-react";

// -- Component Imports --
import { WordPanel } from "./WordPanel";

// -- Utils Imports --
import { keepInView } from "./keepInView";
import { stampLabel } from "../../../lib/lyrics/draftModel";
import { unitKind, unitsOf } from "../../../lib/lyrics/wordMarks";

// -- Type Imports --
import type { TrackRow } from "../../../types";
import type { WordUnit } from "../../../lib/lyrics/wordMarks";
import type { TunerSession } from "./tuner/useLineTuner";
import type { LyricsTransport } from "./useLyricsTransport";
import type { WordSession } from "./useWordSession";

// -- i18n Imports --
import { useT } from "../../../i18n";
import type { Translate } from "../../../i18n";

// -- Style Imports --
import styles from "./WordTiming.module.css";

/** "3 of 7 words", named for what the line's units are. */
export function doneLabel(t: Translate, done: number, units: readonly WordUnit[]): string {
  const n = units.length;
  const kind = unitKind(units);
  if (kind === "chars") return t((d) => d.lyricsEditor.charsDone, { n, done });
  if (kind === "parts") return t((d) => d.lyricsEditor.partsDone, { n, done });
  return t((d) => d.lyricsEditor.wordsDone, { n, done });
}

/** "7 words", named for what the line's units are. */
export function totalLabel(t: Translate, units: readonly WordUnit[]): string {
  const n = units.length;
  const kind = unitKind(units);
  if (kind === "chars") return t((d) => d.lyricsEditor.charsTotal, { n });
  if (kind === "parts") return t((d) => d.lyricsEditor.partsTotal, { n });
  return t((d) => d.lyricsEditor.wordsTotal, { n });
}

/**
 * The Words pass list: the timed lines, one option each, the open one unfolded into its word panel and
 * joined to it as one surface. Focus stays on the list, which a click on a line or a word also lands on,
 * so its keys reach the editor. A closed line says how many of its units are timed.
 */
export function WordTiming({
  session,
  transport,
  tuner,
  track,
  offsetMs,
  listRef,
  scrollRef,
  onRefocus,
}: {
  session: WordSession;
  transport: LyricsTransport;
  tuner: TunerSession;
  track: TrackRow | undefined;
  offsetMs: number;
  listRef: Ref<HTMLDivElement>;
  /** The scroll viewport the list sits in, the only element its active option scrolls. */
  scrollRef: RefObject<HTMLDivElement | null>;
  onRefocus: () => void;
}) {
  const t = useT();
  const base = useId();
  const optionId = (i: number) => `${base}-${i}`;
  const { rows, at, units, stale, seeds } = session;

  useEffect(() => {
    keepInView(scrollRef.current, document.getElementById(optionId(at)));
  }, [at]);

  return (
    <div
      ref={listRef}
      className={styles.list}
      role="listbox"
      tabIndex={0}
      data-timing-scope=""
      aria-label={t((d) => d.lyricsEditor.wordListLabel)}
      aria-activedescendant={at >= 0 ? optionId(at) : undefined}
    >
      {rows.map((r, i) => {
        const stamp = `[${stampLabel(r.startMs - offsetMs)}]`;
        const stanza = r.breakBefore ? styles.stanza : "";
        if (i === at) {
          const done = units.filter((u, j) => u.startMs != null && !stale.has(j)).length;
          const seeded = seeds.filter((s) => s != null).length;
          return (
            <div key={r.row} id={optionId(i)} className={`${styles.open} ${stanza}`} role="option" aria-selected="true">
              <div className={`${styles.row} ${styles.head}`}>
                <span className={styles.stamp}>{stamp}</span>
                <span className={styles.text} dir="auto">
                  {r.line.text}
                </span>
                <span className={styles.count}>
                  {doneLabel(t, done, units)}
                  {seeded > 0 ? ` \u00B7 ${t((d) => d.lyricsEditor.seeded, { n: seeded })}` : ""}
                </span>
              </div>
              <WordPanel
                session={session}
                transport={transport}
                tuner={tuner}
                track={track}
                offsetMs={offsetMs}
                onRefocus={onRefocus}
              />
            </div>
          );
        }
        const closed = unitsOf(r.line);
        const done = closed.filter((u) => u.startMs != null).length;
        return (
          <div
            key={r.row}
            id={optionId(i)}
            className={[styles.row, styles.closed, done === 0 ? styles.todo : "", stanza].join(" ")}
            role="option"
            aria-selected="false"
            onClick={() => {
              session.pickLine(i);
              onRefocus();
            }}
          >
            <span className={styles.stamp}>{stamp}</span>
            <span className={styles.text} dir="auto">
              {r.line.text}
            </span>
            {done === closed.length ? (
              <span className={styles.count}>
                <AudioLines size={13} strokeWidth={1.8} aria-hidden="true" />
                {totalLabel(t, closed)}
              </span>
            ) : done > 0 ? (
              <span className={`${styles.count} ${styles.part}`}>{doneLabel(t, done, closed)}</span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
