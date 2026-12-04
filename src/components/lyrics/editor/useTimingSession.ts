// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- State Imports --
import { useLyricsTunerFolded, useSetLyricsTunerFolded } from "../../../state/preferences/store";

// -- Utils Imports --
import { endTarget, isGapLine, redo, stampLabel, undo } from "../../../lib/lyrics/draftModel";
import { SEEK_STEP } from "../../../state/player/nudge";
import { stepTarget } from "./seekStep";
import type { SeekHold } from "../../player/seekHold";
import { resolveTimingKey, resolveTimingKeyUp } from "../../shell/resolveShortcut";
import {
  NUDGE_MS,
  OFFSET_STEP_MS,
  clearLineEnd,
  fileStamp,
  firstUntimed,
  holdEnds,
  indexOfRow,
  nudgeEnd,
  nudgeLine,
  nudgeOffset,
  playTimeOf,
  stampGap,
  stampLine,
  stampLineEnd,
  stepBack,
  timingRows,
} from "../../../state/lyrics/timing";

// -- Type Imports --
import type { DraftEntry, DraftModel } from "../../../lib/lyrics/draftModel";
import type { TimingRow } from "../../../state/lyrics/timing";
import type { LyricsLineEnd } from "../../../state/preferences/store";
import type { LyricsTransport } from "./useLyricsTransport";

/**
 * An Enter held down in hold mode: the draft row it stamped, the play time and the transport's seek mark
 * when it went down, the entries its stamp left, and the undo step the stamp pushed (null when the stamp
 * changed nothing).
 */
interface Hold {
  row: number;
  playMs: number;
  seekMark: string;
  entries: DraftEntry[];
  step: DraftModel["past"][number] | null;
}

/** The lines a timing session lists, the highlighted one, and what its keys and clicks do. */
export interface TimingSession {
  rows: TimingRow[];
  at: number;
  /** Handles a key on the list or the editor ground; true when it acted. */
  onKey: (event: KeyboardEvent) => boolean;
  /** Handles a key-up on the list or the editor ground: a held Enter let go ends its line. */
  onKeyUp: (event: KeyboardEvent) => void;
  /** Forgets a held Enter, so a key-up lost elsewhere never ends a line later. */
  cancelHold: () => void;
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
 * With `lineEnd` "hold", an Enter held for `HOLD_MIN_MS` of play time also ends its line when let go.
 * T folds and unfolds the line tuner.
 */
export function useTimingSession({
  model,
  transport,
  patch,
  announce,
  lineEnd,
  labels,
}: {
  model: DraftModel | null;
  transport: LyricsTransport;
  patch: (edit: (model: DraftModel) => DraftModel) => void;
  announce: (text: string) => void;
  lineEnd: LyricsLineEnd;
  labels: {
    line: (n: number, time: string) => string;
    gap: (time: string) => string;
    end: (n: number, time: string) => string;
    endCleared: (n: number) => string;
    offset: (offsetMs: number) => string;
  };
}): TimingSession {
  const rows = useMemo(() => (model ? timingRows(model) : []), [model]);
  const [at, setAt] = useState(() => firstUntimed(rows));
  const caretSeq = model?.caretSeq ?? 0;
  const seenSeq = useRef(caretSeq);
  // The last Left or Right target, so a held key compounds before the position reports.
  const seekPending = useRef<SeekHold | null>(null);
  const hold = useRef<Hold | null>(null);
  const tunerFolded = useLyricsTunerFolded();
  const setTunerFolded = useSetLyricsTunerFolded();

  useEffect(() => {
    if (caretSeq === seenSeq.current) return;
    seenSeq.current = caretSeq;
    if (model?.caret) setAt(indexOfRow(rows, model.caret.row));
  }, [caretSeq]);

  // A key-up the window never sees, as when it loses focus mid-hold, must not end a line later.
  useEffect(() => {
    const drop = () => {
      hold.current = null;
    };
    window.addEventListener("blur", drop);
    return () => window.removeEventListener("blur", drop);
  }, []);

  const shown = (stampMs: number, offsetMs: number) => stampLabel(playTimeOf(stampMs, offsetMs));

  // The line at `index` once the edit lands, read back for the announcement.
  const announceLine = (next: DraftModel, index: number) => {
    const line = timingRows(next)[index]?.line;
    if (!line || line.stamps.length === 0) return;
    const time = shown(line.stamps[0], next.offsetMs);
    announce(isGapLine(line) ? labels.gap(time) : labels.line(index + 1, time));
  };

  // The end of draft row `row` once the edit lands, read back for the announcement.
  const announceEnd = (next: DraftModel, row: number) => {
    const after = timingRows(next);
    const index = after.findIndex((r) => r.row === row);
    const end = after[index]?.end;
    if (end) announce(labels.end(index + 1, shown(end.ms, next.offsetMs)));
  };

  const apply = (edit: (m: DraftModel) => DraftModel, after: (next: DraftModel, prev: DraftModel) => void) => {
    patch((m) => {
      const next = edit(m);
      if (next !== m) after(next, m);
      return next;
    });
  };

  const onKey = (event: KeyboardEvent): boolean => {
    // A fresh key-down drops any earlier hold; only a held Enter's own repeats keep it.
    if (!event.repeat) hold.current = null;
    const action = resolveTimingKey(event);
    if (action == null) return false;
    event.preventDefault();
    // A held key stamps once: its repeats would stamp the lines after it at the same moment.
    const once = action === "stamp" || action === "end" || action === "back" || action === "clearEnd";
    if (event.repeat && (once || action === "tune")) return true;
    switch (action) {
      case "stamp": {
        const ms = transport.positionMs();
        const mark = transport.seekMark();
        const row = rows[at]?.row;
        apply(
          (m) => stampLine(m, rows, at, ms),
          (next, prev) => {
            announceLine(next, at);
            if (lineEnd !== "hold" || row == null) return;
            const step = next.past !== prev.past ? next.past[next.past.length - 1] : null;
            hold.current = { row, playMs: ms, seekMark: mark, entries: next.entries, step };
          },
        );
        break;
      }
      case "end": {
        const ms = transport.positionMs();
        apply(
          (m) => stampGap(m, rows, at, ms),
          (next, prev) => {
            const stamp = fileStamp(ms, prev.offsetMs);
            const ended = endTarget(prev, stamp);
            if (ended != null) announceEnd(next, ended);
            else announce(labels.gap(shown(stamp, prev.offsetMs)));
          },
        );
        break;
      }
      case "clearEnd": {
        const target = rows[at];
        apply(
          (m) => clearLineEnd(m, rows, at),
          () => {
            if (target?.end) announce(labels.endCleared(at + 1));
          },
        );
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
      case "endEarlier":
      case "endLater": {
        const delta = action === "endEarlier" ? -NUDGE_MS : NUDGE_MS;
        const row = rows[at]?.row;
        apply(
          (m) => nudgeEnd(m, rows, at, delta),
          (next) => {
            if (row != null) announceEnd(next, row);
          },
        );
        break;
      }
      case "undo":
        patch(undo);
        break;
      case "redo":
        patch(redo);
        break;
      case "tune":
        setTunerFolded(!tunerFolded);
        break;
    }
    return true;
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (resolveTimingKeyUp(event) == null) return;
    const held = hold.current;
    hold.current = null;
    if (!held || lineEnd !== "hold") return;
    // A seek during the hold, by key or pointer, leaves no span the line was sung over.
    if (transport.seekMark() !== held.seekMark) return;
    const ms = transport.positionMs();
    // A paused play head does not advance, so a press held while paused is a tap.
    if (!holdEnds(held.playMs, ms)) return;
    apply(
      (m) => {
        // An edit since the press means the row it stamped may no longer be that line.
        if (m.entries !== held.entries) return m;
        return stampLineEnd(m, rows, at, held.row, ms, held.step);
      },
      (next) => announceEnd(next, held.row),
    );
  };

  const cancelHold = () => {
    hold.current = null;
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

  return { rows, at, onKey, onKeyUp, cancelHold, pick, stepOffset, restart };
}
