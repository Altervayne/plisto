// -- Framework Imports --
import { useEffect, useRef, useState } from "react";

// -- Library Imports --
import type { CSSProperties, KeyboardEvent, PointerEvent, Ref } from "react";

// -- Format Imports --
import { formatDuration } from "../../lib/format";

// -- State Imports --
import { SEEK_STEP } from "../../state/player/nudge";

// -- Hook Imports --
import { HOLD_TIMEOUT_MS, shownPosition } from "./seekHold";
import type { SeekHold } from "./seekHold";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SeekBar.module.css";

/** Clamps a ratio into 0..1. */
function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * The scrubbable playhead: a thin track with an accent fill, a handle that surfaces on hover or
 * focus, and the elapsed / total times below. Built on the ProgressLine track/fill vocabulary.
 *
 * Commit-on-release: a drag holds a local position and paints the fill and handle from it, ignoring
 * the incoming prop so the engine's ticks never fight the thumb, then seeks once on release. A track
 * with no known length renders inert - there is nowhere to seek to. Keyboard: arrows nudge, Home/End
 * jump to the ends, each seeking at once and stepping from the shown value.
 *
 * After a seek the bar holds the target until the reported position lands near it (or a timeout passes),
 * so the thumb does not drop back to the stale position in between.
 *
 * `listenedOnly` swaps the whole bar for the listened time, for an item that cannot be scrubbed (a plugin
 * stream with no known length or no seek). `note` is one static word: between the two times when
 * scrubbing, or in place of the listened time when not. `mark` shades a span of the track, in seconds.
 */
export function SeekBar({
  position,
  duration,
  onSeek,
  listenedOnly = false,
  note = null,
  mark = null,
  trackKey = null,
  scrubberRef,
}: {
  position: number;
  duration: number;
  onSeek: (secs: number) => void;
  listenedOnly?: boolean;
  note?: string | null;
  mark?: { from: number; to: number } | null;
  /** The playing track's identity; a change drops any held seek, whatever the durations. */
  trackKey?: number | string | null;
  /** The scrubber's box, rail and times; unset while only the listened time shows. */
  scrubberRef?: Ref<HTMLDivElement>;
}) {
  const t = useT();
  const railRef = useRef<HTMLDivElement>(null);
  // The dragged position, or null when not scrubbing. While set it drives the fill and handle, so the
  // thumb tracks the pointer rather than the engine's live position underneath it.
  const [scrubbing, setScrubbing] = useState<number | null>(null);
  const [held, setHeld] = useState<SeekHold | null>(null);

  // Let the hold go once the report lands, when it times out (a paused player sends no reports), and on
  // another track.
  useEffect(() => {
    if (held && shownPosition(held, position, performance.now()).hold == null) setHeld(null);
  }, [held, position]);
  useEffect(() => {
    if (!held) return;
    const id = setTimeout(() => setHeld(null), HOLD_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [held]);
  useEffect(() => setHeld(null), [duration, trackKey]);

  const known = duration > 0;
  const value = scrubbing ?? shownPosition(held, position, performance.now()).value;

  const seek = (secs: number) => {
    setHeld({ secs, since: performance.now() });
    onSeek(secs);
  };
  const pct = known ? clamp01(value / duration) * 100 : 0;
  const markStyle =
    known && mark
      ? { left: `${clamp01(mark.from / duration) * 100}%`, width: `${clamp01((mark.to - mark.from) / duration) * 100}%` }
      : null;

  // The seconds under the pointer, from its x within the rail.
  const secsFromPointer = (e: PointerEvent<HTMLDivElement>): number => {
    const rail = railRef.current;
    if (!rail) return 0;
    const rect = rail.getBoundingClientRect();
    return clamp01((e.clientX - rect.left) / rect.width) * duration;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!known) return;
    const secs = secsFromPointer(e);
    setScrubbing(secs);
    railRef.current?.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (scrubbing == null) return;
    setScrubbing(secsFromPointer(e));
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (scrubbing == null) return;
    const secs = secsFromPointer(e);
    railRef.current?.releasePointerCapture(e.pointerId);
    setScrubbing(null);
    seek(secs);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!known) return;
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        seek(Math.max(0, value - SEEK_STEP));
        break;
      case "ArrowRight":
        e.preventDefault();
        seek(Math.min(duration, value + SEEK_STEP));
        break;
      case "Home":
        e.preventDefault();
        seek(0);
        break;
      case "End":
        e.preventDefault();
        seek(duration);
        break;
      default:
        break;
    }
  };

  if (listenedOnly) {
    return (
      <div className={styles.listened}>
        <span className={`${styles.listenedText} tabular`}>
          {note ?? t((d) => d.player.stream.listened, { time: formatDuration(position) })}
        </span>
      </div>
    );
  }

  return (
    <div ref={scrubberRef} className={styles.seek}>
      <div
        ref={railRef}
        className={styles.rail}
        style={{ "--pct": `${pct}%` } as CSSProperties}
        role="slider"
        tabIndex={known ? 0 : -1}
        aria-label={t((d) => d.player.seek)}
        aria-valuemin={0}
        aria-valuemax={known ? Math.round(duration) : 0}
        aria-valuenow={Math.round(value)}
        aria-valuetext={formatDuration(value)}
        aria-disabled={known ? undefined : true}
        data-scrubbing={scrubbing != null ? "" : undefined}
        data-inert={known ? undefined : ""}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <div className={styles.track}>
          {markStyle ? <div className={styles.mark} style={markStyle} /> : null}
          <div className={styles.fill} />
        </div>
        <div className={styles.handle} aria-hidden="true" />
      </div>
      <div className={styles.times}>
        <span className={`${styles.time} tabular`}>{formatDuration(value)}</span>
        {note ? <span className={`${styles.time} tabular`}>{note}</span> : null}
        <span className={`${styles.time} tabular`}>{formatDuration(known ? duration : null)}</span>
      </div>
    </div>
  );
}
