// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- State Imports --
import { useLyricsTunerFolded, useSetLyricsTunerFolded } from "../../../state/preferences/store";

// -- Utils Imports --
import { endTarget, isGapLine, redo, stampLabel, undo } from "../../../lib/lyrics/draftModel";
import { SEEK_STEP } from "../../../state/player/nudge";
import { stepTarget } from "./seekStep";
import { liveRestamp } from "./restamp";
import { moveSelection } from "./selection";
import type { Selection, SelectionKind } from "./selection";
import type { Restamp } from "./restamp";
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

export type { Restamp } from "./restamp";

/** The lines a timing session lists, the highlighted one, and what its keys and clicks do. */
export interface TimingSession {
  rows: TimingRow[];
  at: number;
  /** The last restamp, while its row still holds the stamp it wrote; null after anything else. */
  restamp: Restamp | null;
  /** Forgets the restamp, on a track or pass change. */
  clearRestamp: () => void;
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
  /** Grows only when the highlight moves to another line, with why: a pick, or a stamp advancing it. */
  selection: Selection;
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
    lineWas: (n: number, time: string, was: string) => string;
    endDropped: string;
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
  const [selection, setSelection] = useState<Selection>({ seq: 0, kind: "pick" });
  // Why the next caret move happens: a stamp that changed the draft advances, anything else (undo, redo) is a pick.
  const caretCause = useRef<SelectionKind>("pick");
  const [restamp, setRestamp] = useState<Restamp | null>(null);
  const restampSeq = useRef(0);
  const tunerFolded = useLyricsTunerFolded();
  const setTunerFolded = useSetLyricsTunerFolded();

  useEffect(() => {
    if (caretSeq === seenSeq.current) return;
    seenSeq.current = caretSeq;
    const cause = caretCause.current;
    caretCause.current = "pick";
    if (model?.caret) select(indexOfRow(rows, model.caret.row), cause);
  }, [caretSeq]);

  // A key-up the window never sees, as when it loses focus mid-hold, must not end a line later.
  useEffect(() => {
    const drop = () => {
      hold.current = null;
    };
    window.addEventListener("blur", drop);
    return () => window.removeEventListener("blur", drop);
  }, []);

  // Moves the highlight; the selection signal grows only when it lands on another line.
  const select = (to: number, kind: SelectionKind) => {
    setAt(to);
    setSelection((s) => moveSelection(s, at, to, kind));
  };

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

  // The stamp of the line at `index` once the edit lands, with the restamp and a dropped end it left.
  const announceStamp = (next: DraftModel, prev: DraftModel, index: number) => {
    const before = timingRows(prev)[index];
    const after = timingRows(next)[index];
    const was = before?.line.stamps[0];
    const now = after?.line.stamps[0];
    if (was == null || now == null || was === now || before.row !== after.row) {
      setRestamp(null);
      announceLine(next, index);
      return;
    }
    const wasMs = playTimeOf(was, prev.offsetMs);
    restampSeq.current += 1;
    setRestamp({ row: after.row, wasMs, stampMs: now, seq: restampSeq.current });
    const said = labels.lineWas(index + 1, shown(now, next.offsetMs), stampLabel(wasMs));
    announce(before.end && !after.end ? `${said} ${labels.endDropped}` : said);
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
    caretCause.current = "pick";
    // Playing and seeking leave a restamp on show; any other key moves on from it.
    if (action !== "stamp" && action !== "toggle" && action !== "seekBack" && action !== "seekForward") {
      setRestamp(null);
    }
    switch (action) {
      case "stamp": {
        const ms = transport.positionMs();
        const mark = transport.seekMark();
        const row = rows[at]?.row;
        apply(
          (m) => stampLine(m, rows, at, ms),
          (next, prev) => {
            caretCause.current = "advance";
            announceStamp(next, prev, at);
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
            caretCause.current = "advance";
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
        select(stepBack(at), "pick");
        break;
      case "up":
        select(Math.max(0, at - 1), "pick");
        break;
      case "down":
        if (at < rows.length - 1) select(at + 1, "pick");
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
      (next) => {
        caretCause.current = "advance";
        announceEnd(next, held.row);
      },
    );
  };

  const cancelHold = () => {
    hold.current = null;
  };

  const pick = (index: number) => {
    select(index, "pick");
    setRestamp(null);
    const stamp = rows[index]?.line.stamps[0];
    if (stamp != null && model) transport.moveTo(playTimeOf(stamp, model.offsetMs));
  };

  const stepOffset = (direction: -1 | 1) => {
    apply(
      (m) => nudgeOffset(m, rows, at, direction * OFFSET_STEP_MS),
      (next) => announce(labels.offset(next.offsetMs)),
    );
  };

  const restart = () => {
    setRestamp(null);
    select(firstUntimed(rows), "pick");
  };

  const clearRestamp = useCallback(() => setRestamp(null), []);

  return { rows, at, restamp: liveRestamp(restamp, rows), clearRestamp, onKey, onKeyUp, cancelHold, pick, stepOffset, restart, selection };
}
