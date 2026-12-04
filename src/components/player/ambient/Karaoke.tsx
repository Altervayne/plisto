// -- Framework Imports --
import { useLayoutEffect, useMemo, useRef } from "react";

// -- State Imports --
import { usePlayerStore } from "../../../state/player/store";
import { sweepOfRow, sweepProgress } from "../../../state/player/karaokeSweep";
import { anchorClock, clockAt } from "../../../state/player/lyricsClock";
import { subscribeStatus } from "../../../state/player/useLyricsLine";

// -- Type Imports --
import type { LyricsDoc } from "../../../types";
import type { LyricsTimeline } from "../../../state/player/lyricsTimeline";

// -- Style Imports --
import styles from "./Karaoke.module.css";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The current line of karaoke mode: one span per word, each filled left to right by its `--p`. The fill is
 * written straight onto the spans each animation frame from the lyrics clock, so a sweep renders nothing in
 * React; the frames run only while the song plays. Under reduced motion no frame runs and the stylesheet
 * shows every word whole, as does a line with the sweep off. An instrumental gap shows three dots. An
 * `arriving` line eases its unsung words in from the next-up ink.
 */
export function KaraokeLine({
  doc,
  timeline,
  row,
  sweep,
  arriving = false,
}: {
  doc: LyricsDoc;
  timeline: LyricsTimeline;
  row: number;
  sweep: boolean;
  arriving?: boolean;
}) {
  const words = useMemo(() => sweepOfRow(doc, timeline, row), [doc, timeline, row]);
  const lineRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const el = lineRef.current;
    if (!el || words.length === 0 || !sweep || reducedMotion()) return;
    const spans = Array.from(el.children) as HTMLElement[];
    const written: string[] = [];
    let clock = anchorClock(null, usePlayerStore.getState().status, performance.now());
    let frame = 0;

    const paint = () => {
      const progress = sweepProgress(words, clockAt(clock, performance.now()), false);
      progress.forEach((p, i) => {
        const value = p.toFixed(3);
        if (written[i] === value) return;
        written[i] = value;
        spans[i].style.setProperty("--p", value);
      });
    };
    const run = () => {
      paint();
      frame = requestAnimationFrame(run);
    };
    // Paint once now, and keep painting only while the song plays.
    const sync = () => {
      cancelAnimationFrame(frame);
      paint();
      if (clock.playing) frame = requestAnimationFrame(run);
    };

    sync();
    const unsubscribe = subscribeStatus((status) => {
      clock = anchorClock(clock, status, performance.now());
      sync();
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      // Inline fills would beat the stylesheet when the sweep turns off or reduced motion switches on.
      spans.forEach((span) => span.style.removeProperty("--p"));
    };
  }, [words, sweep]);

  const current = timeline.rows[row];
  if (current?.gap) {
    return (
      <span className={styles.gapDots}>
        <i />
        <i />
        <i />
      </span>
    );
  }
  return (
    <span
      ref={lineRef}
      className={`${styles.line}${sweep ? "" : ` ${styles.whole}`}${arriving ? ` ${styles.arriving}` : ""}`}
    >
      {words.length > 0
        ? words.map((w, i) => (
            <span key={i} className={styles.word}>
              {w.text}
            </span>
          ))
        : current?.text}
    </span>
  );
}
