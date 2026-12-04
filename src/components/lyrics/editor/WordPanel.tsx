// -- Framework Imports --
import { useMemo, useRef } from "react";
import type { MouseEvent } from "react";

// -- Icon Imports --
import { Mic } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Kbd } from "./Kbd";
import { LineTuner } from "./tuner/LineTuner";

// -- Hook Imports --
import { usePrefersReducedMotion } from "../../../hooks/usePrefersReducedMotion";
import { usePlayFrame } from "./usePlayFrame";

// -- Utils Imports --
import { stampLabel } from "../../../lib/lyrics/draftModel";
import { buildSweep, sweepProgress } from "../../../state/player/karaokeSweep";
import { lineEndMs } from "../../../state/lyrics/wordTiming";
import { wordLane } from "./wordLane";

// -- Type Imports --
import type { TrackRow } from "../../../types";
import type { WordUnit } from "../../../lib/lyrics/wordMarks";
import type { TunerSession } from "./tuner/useLineTuner";
import type { WordSession } from "./useWordSession";
import type { LyricsTransport } from "./useLyricsTransport";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./WordTiming.module.css";

/** The character offset under a click inside a word cell's text, or null where the engine cannot say. */
function offsetAt(event: MouseEvent, unit: WordUnit): number | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const range = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
  if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) return null;
  const cell = (event.currentTarget as HTMLElement).querySelector("[data-word-text]");
  if (!cell?.contains(range.startContainer)) return null;
  let at = unit.from;
  for (const node of Array.from(cell.childNodes)) {
    if (node === range.startContainer) return at + range.startOffset;
    at += node.textContent?.length ?? 0;
  }
  return null;
}

/**
 * The open line's word panel: the line tuner inline, its strip carrying a block per timed unit, the
 * highlighted boundary and a drag grip on each word's start; under the strip the units with their stamps,
 * or the karaoke sweep while Preview line plays; and the loop's span with "Keep seeds" and "Preview line".
 * Time runs in reading direction, so a right-to-left line runs right to left. The sweep is painted each
 * frame, outside React.
 */
export function WordPanel({
  session,
  transport,
  tuner,
  track,
  offsetMs,
  onRefocus,
}: {
  session: WordSession;
  transport: LyricsTransport;
  tuner: TunerSession;
  track: TrackRow | undefined;
  offsetMs: number;
  /** Hands focus back to the list after a button or a word took it. */
  onRefocus: () => void;
}) {
  const t = useT();
  const reduced = usePrefersReducedMotion();
  const { row, units, cur, seeds, stale, flash, rtl, splitAt, sweep, loop, pass, pendingEnd } = session;
  const sweepRef = useRef<HTMLDivElement | null>(null);
  const n = units.length;

  const play = (ms: number) => ms - offsetMs;

  const sweepWords = useMemo(
    () => (row ? buildSweep(row.line, play(row.startMs), row.nextMs == null ? null : play(row.nextMs), offsetMs) : []),
    [row, offsetMs],
  );

  usePlayFrame(sweep && transport.sounding, transport.positionMs, (pos) => {
    const box = sweepRef.current;
    if (!box) return;
    const progress = sweepProgress(sweepWords, pos, reduced);
    Array.from(box.children).forEach((el, i) => {
      (el as HTMLElement).style.setProperty("--p", (progress[i] ?? 0).toFixed(3));
    });
  });

  if (!row || !loop) return null;
  const startOf = (j: number) => (stale.has(j) ? null : units[j].startMs);

  const pickWord = (event: MouseEvent, j: number) => {
    const at = event.altKey && j < n ? offsetAt(event, units[j]) : null;
    if (at != null && at > units[j].from && at < units[j].to) session.toggleSplit(at);
    else if (at != null && at === units[j].from && units[j].split) session.toggleSplit(at);
    else session.pickUnit(j);
    onRefocus();
  };

  const cellText = (u: WordUnit) => {
    if (splitAt == null || splitAt <= u.from || splitAt >= u.to) return u.text;
    const k = splitAt - u.from;
    return (
      <>
        {u.text.slice(0, k)}
        <span className={styles.splitCaret} aria-hidden="true" />
        {u.text.slice(k)}
      </>
    );
  };

  const words = units.map((u, j) => {
    const seed = u.startMs == null ? seeds[j] : null;
    const cls = [
      styles.word,
      startOf(j) != null ? styles.done : "",
      seed != null ? styles.seed : "",
      stale.has(j) ? styles.stale : "",
      u.split ? styles.split : "",
      j === cur ? styles.cur : "",
      j === flash ? styles.early : "",
    ].join(" ");
    const ms = u.startMs ?? seed;
    return (
      <span key={u.from} className={cls} aria-current={j === cur ? "true" : undefined} onClick={(e) => pickWord(e, j)}>
        <span data-word-text="">{cellText(u)}</span>
        <small className={styles.wordStamp}>{ms == null ? "--:--.--" : stampLabel(play(ms))}</small>
        {pendingEnd?.unit === j ? (
          <small className={`${styles.wordStamp} ${styles.pendingStamp}`}>
            {t((d) => d.lyricsEditor.wordEnds, { time: stampLabel(play(pendingEnd.ms)) })}
          </small>
        ) : null}
        {u.endMs != null && j < n - 1 && pendingEnd?.unit !== j ? (
          <small className={styles.wordStamp}>{t((d) => d.lyricsEditor.wordEnds, { time: stampLabel(play(u.endMs)) })}</small>
        ) : null}
      </span>
    );
  });
  const closing = units[n - 1]?.endMs;
  words.push(
    <span
      key="end"
      className={[styles.word, styles.end, closing != null ? styles.done : "", cur === n ? styles.cur : "", flash === n ? styles.early : ""].join(" ")}
      aria-current={cur === n ? "true" : undefined}
      onClick={(e) => pickWord(e, n)}
    >
      {t((d) => d.lyricsEditor.endOfLine)}
      <small className={styles.wordStamp}>
        {closing != null ? stampLabel(play(closing)) : t((d) => d.lyricsEditor.nextLine)}
      </small>
    </span>,
  );

  const laneView = wordLane({
    units,
    seeds,
    stale,
    pendingEnd,
    cur,
    lineEndMs: lineEndMs(row, units),
    offsetMs,
    endLabel: t((d) => d.lyricsEditor.endOfLine),
  });
  const lane = session.drag ? { ...laneView, drag: session.drag } : laneView;

  const done = units.filter((_, j) => startOf(j) != null).length;
  const seededCount = seeds.filter((s) => s != null).length;

  return (
    <div className={styles.panel}>
      <LineTuner tuner={tuner} track={track} words={lane}>
        {sweep ? (
          <div ref={sweepRef} className={styles.sweep} dir={rtl ? "rtl" : "auto"} style={{ ["--dir" as string]: rtl ? "270deg" : "90deg" }}>
            {sweepWords.map((w, i) => (
              <span key={i} className={styles.sweepWord}>
                {w.text}
              </span>
            ))}
          </div>
        ) : (
          <div className={styles.words} dir={rtl ? "rtl" : "ltr"}>
            {words}
          </div>
        )}
      </LineTuner>
      <div className={styles.foot}>
        <span className="tabular">
          {t((d) => d.lyricsEditor.loopSpan, { from: stampLabel(loop.fromMs), to: stampLabel(loop.toMs) })}
          {pass > 1 ? ` \u00B7 ${t((d) => d.lyricsEditor.loopPass, { n: pass })}` : ""}
        </span>
        <span className={styles.grow} />
        {seededCount > 0 && done < n ? (
          <QuietButton
            onClick={() => {
              session.keep();
              onRefocus();
            }}
          >
            {t((d) => d.lyricsEditor.keepSeeds)}
            <Kbd>{`${t((d) => d.lyricsEditor.keyCtrl)}+${t((d) => d.lyricsEditor.keyEnter)}`}</Kbd>
          </QuietButton>
        ) : null}
        <QuietButton
          onClick={() => {
            session.previewLine();
            onRefocus();
          }}
        >
          <Mic size={14} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.lyricsEditor.previewLine)}
          <Kbd>P</Kbd>
        </QuietButton>
      </div>
    </div>
  );
}
