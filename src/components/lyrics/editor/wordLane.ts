/*
 * The Words pass's lane on the tuner strip, framework-free: a block per unit that has a stamp or a seed,
 * running to where the next timed unit starts (or its own end), and the highlighted boundary. The session
 * holds file time; the lane is drawn in play time.
 */

// -- Type Imports --
import type { WordUnit } from "../../../lib/lyrics/wordMarks";
import type { PendingEnd } from "../../../state/lyrics/wordTiming";
import type { StripWords } from "./tuner/StripWordLane";

/** The open line's units with the session's view of them, in file time. */
export interface WordLaneInput {
  units: readonly WordUnit[];
  seeds: readonly (number | null)[];
  stale: ReadonlySet<number>;
  pendingEnd: PendingEnd | null;
  /** The highlighted unit; `units.length` is the end of the line. */
  cur: number;
  lineEndMs: number;
  offsetMs: number;
  /** What the tip names the end of the line. */
  endLabel: string;
}

/** The lane for the open line. A stepped-back stamp still draws, dimmed, until it is replaced. */
export function wordLane({ units, seeds, stale, pendingEnd, cur, lineEndMs, offsetMs, endLabel }: WordLaneInput): StripWords {
  const n = units.length;
  const startOf = (j: number) => (stale.has(j) ? null : units[j].startMs);
  const endOf = (j: number) => {
    if (pendingEnd?.unit === j) return pendingEnd.ms;
    const end = units[j].endMs;
    if (end != null && j < n - 1) return end;
    for (let k = j + 1; k < n; k++) {
      const s = startOf(k) ?? seeds[k];
      if (s != null) return s;
    }
    return lineEndMs;
  };

  const blocks = units.flatMap((u, j) => {
    const s = u.startMs ?? seeds[j];
    if (s == null) return [];
    return [
      {
        text: u.text,
        startMs: s - offsetMs,
        endMs: endOf(j) - offsetMs,
        seed: u.startMs == null,
        stale: stale.has(j),
        pending: pendingEnd?.unit === j,
      },
    ];
  });

  const focusMs = cur >= n ? lineEndMs : (units[cur]?.startMs ?? seeds[cur] ?? null);
  const focus = focusMs == null ? null : { ms: focusMs - offsetMs, text: cur < n ? units[cur].text : endLabel };
  return { blocks, focus };
}
