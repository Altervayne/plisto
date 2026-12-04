// -- Utils Imports --
import { stampLabel } from "../../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { Bound } from "../../../../state/lyrics/lineTune";

// -- Style Imports --
import styles from "./TunerStrip.module.css";

/** A tip this close to a strip edge hangs inward, so it is never cut off. */
const TIP_ROOM_PX = 60;

/** A word block over the waveform, in play-time ms. */
export interface StripWord {
  text: string;
  startMs: number;
  endMs: number;
  /** A seed: an interpolated time not kept yet. */
  seed: boolean;
  /** Stepped back over: its stamp waits to be replaced. */
  stale: boolean;
  /** Its end waits for the next word's stamp. */
  pending: boolean;
}

/** A word boundary the strip can drag: unit `b`'s start and the range it moves in, in play-time ms. */
export interface StripWordGrip {
  b: number;
  ms: number;
  text: string;
  min: number;
  max: number;
}

/** The word boundaries a drag can move, and where the moves go. Times are play time. */
export interface StripWordDrag {
  grips: readonly StripWordGrip[];
  /** The bound the running drag is held at, null while it moves freely. */
  stop: Bound | null;
  onDragStart: (b: number) => void;
  /** A raw, unsnapped running time. */
  onDrag: (b: number, ms: number) => void;
  onDragEnd: (b: number) => void;
}

/** The Words pass lane: the open line's word blocks and the boundary its keys act on. */
export interface StripWords {
  blocks: readonly StripWord[];
  /** The highlighted boundary, null while it has no time. */
  focus: { ms: number; text: string } | null;
  drag?: StripWordDrag;
}

/**
 * The word lane above the waveform: a block per timed word, cut at the strip's edges, and the highlighted
 * boundary with its tip while it is in view. `x` is the strip's time-to-pixel mapping, already mirrored
 * for a right-to-left line.
 */
export function StripWordLane({ words, x, width }: { words: StripWords; x: (ms: number) => number; width: number }) {
  const clampX = (ms: number) => Math.min(width, Math.max(0, x(ms)));
  const focusX = words.focus ? x(words.focus.ms) : -1;
  const focus = focusX >= 0 && focusX <= width ? words.focus : null;
  return (
    <>
      <div className={styles.wordLane} aria-hidden="true">
        {words.blocks.map((w) => {
          const a = clampX(w.startMs);
          const b = clampX(w.endMs);
          if (a === b) return null;
          return (
            <span
              key={`${w.startMs}-${w.text}`}
              className={styles.wordBlock}
              dir="auto"
              data-seed={w.seed ? "" : undefined}
              data-stale={w.stale ? "" : undefined}
              data-pending={w.pending ? "" : undefined}
              style={{ left: Math.min(a, b) + 1, width: Math.max(2, Math.abs(b - a) - 2) }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
      {focus ? (
        <i className={styles.wordFocus} style={{ left: focusX }} aria-hidden="true">
          <span
            className={styles.wordTip}
            data-side={focusX < TIP_ROOM_PX ? "r" : focusX > width - TIP_ROOM_PX ? "l" : undefined}
          >
            <bdi>{focus.text}</bdi> <b>{stampLabel(focus.ms)}</b>
          </span>
        </i>
      ) : null}
    </>
  );
}
