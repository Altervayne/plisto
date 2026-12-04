// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Utils Imports --
import { redo, stampLabel, undo } from "../../../lib/lyrics/draftModel";
import { SEEK_STEP } from "../../../state/player/nudge";
import { stepTarget } from "./seekStep";
import type { SeekHold } from "../../player/seekHold";
import { resolveTimingKey } from "../../shell/resolveShortcut";
import {
  NUDGE_MS,
  OFFSET_STEP_MS,
  firstUntimed,
  indexOfRow,
  nudgeLine,
  nudgeOffset,
  playTimeOf,
  stampGap,
  stampLine,
  stepBack,
  timingRows,
} from "../../../state/lyrics/timing";

// -- Type Imports --
import type { DraftModel } from "../../../lib/lyrics/draftModel";
import type { TimingRow } from "../../../state/lyrics/timing";
import type { LyricsTransport } from "./useLyricsTransport";

/** The lines a timing session lists, the highlighted one, and what its keys and clicks do. */
export interface TimingSession {
  rows: TimingRow[];
  at: number;
  /** Handles a key on the list or the editor ground; true when it acted. */
  onKey: (event: KeyboardEvent) => boolean;
  /** A click on a line: it is highlighted, and the play head moves to its time when it has one. */
  pick: (index: number) => void;
  stepOffset: (direction: -1 | 1) => void;
  /** Puts the highlight back on the first line with no time, as on entering Timing. */
  restart: () => void;
}

/**
 * Timing mode's session over the draft. The highlight starts on the first line with no time; after an
 * edit it follows the caret the draft model left, so an undo puts it back on the line it restored. Each
 * stamp, nudge and offset step is announced through `announce`, with the line's number and its time.
 */
export function useTimingSession({
  model,
  transport,
  patch,
  announce,
  labels,
}: {
  model: DraftModel | null;
  transport: LyricsTransport;
  patch: (edit: (model: DraftModel) => DraftModel) => void;
  announce: (text: string) => void;
  labels: {
    line: (n: number, time: string) => string;
    gap: (time: string) => string;
    offset: (offsetMs: number) => string;
  };
}): TimingSession {
  const rows = useMemo(() => (model ? timingRows(model) : []), [model]);
  const [at, setAt] = useState(() => firstUntimed(rows));
  const caretSeq = model?.caretSeq ?? 0;
  const seenSeq = useRef(caretSeq);
  // The last Left or Right target, so a held key compounds before the position reports.
  const seekPending = useRef<SeekHold | null>(null);

  useEffect(() => {
    if (caretSeq === seenSeq.current) return;
    seenSeq.current = caretSeq;
    if (model?.caret) setAt(indexOfRow(rows, model.caret.row));
  }, [caretSeq]);

  const shown = (stampMs: number, offsetMs: number) => stampLabel(playTimeOf(stampMs, offsetMs));

  // The line at `index` once the edit lands, read back for the announcement.
  const announceLine = (next: DraftModel, index: number) => {
    const line = timingRows(next)[index]?.line;
    if (!line || line.stamps.length === 0) return;
    const time = shown(line.stamps[0], next.offsetMs);
    announce(line.text === "" ? labels.gap(time) : labels.line(index + 1, time));
  };

  const apply = (edit: (m: DraftModel) => DraftModel, after: (next: DraftModel) => void) => {
    patch((m) => {
      const next = edit(m);
      if (next !== m) after(next);
      return next;
    });
  };

  const onKey = (event: KeyboardEvent): boolean => {
    const action = resolveTimingKey(event);
    if (action == null) return false;
    event.preventDefault();
    // A held key stamps once: its repeats would stamp the lines after it at the same moment.
    if (event.repeat && (action === "stamp" || action === "gap" || action === "back")) return true;
    switch (action) {
      case "stamp": {
        const ms = transport.positionMs();
        apply((m) => stampLine(m, rows, at, ms), (next) => announceLine(next, at));
        break;
      }
      case "gap": {
        const ms = transport.positionMs();
        apply((m) => stampGap(m, rows, at, ms), (next) => announceLine(next, at));
        break;
      }
      case "back":
        setAt(stepBack(at));
        break;
      case "up":
        setAt(Math.max(0, at - 1));
        break;
      case "down":
        if (at < rows.length - 1) setAt(at + 1);
        break;
      case "toggle":
        transport.toggle();
        break;
      case "seekBack":
      case "seekForward":
      {
        const delta = (action === "seekBack" ? -SEEK_STEP : SEEK_STEP) * 1000;
        const step = stepTarget(
          seekPending.current,
          transport.positionMs(),
          delta,
          transport.durationSecs * 1000,
          performance.now(),
        );
        seekPending.current = step.hold;
        transport.seekTo(step.targetMs);
        break;
      }
      // Up is earlier in the list, so Alt+Up moves a line earlier in the song.
      case "earlier":
      case "later": {
        const delta = action === "earlier" ? -NUDGE_MS : NUDGE_MS;
        apply((m) => nudgeLine(m, rows, at, delta), (next) => announceLine(next, at));
        break;
      }
      case "undo":
        patch(undo);
        break;
      case "redo":
        patch(redo);
        break;
    }
    return true;
  };

  const pick = (index: number) => {
    setAt(index);
    const stamp = rows[index]?.line.stamps[0];
    if (stamp != null && model) transport.moveTo(playTimeOf(stamp, model.offsetMs));
  };

  const stepOffset = (direction: -1 | 1) => {
    apply(
      (m) => nudgeOffset(m, rows, at, direction * OFFSET_STEP_MS),
      (next) => announce(labels.offset(next.offsetMs)),
    );
  };

  const restart = () => setAt(firstUntimed(rows));

  return { rows, at, onKey, pick, stepOffset, restart };
}
