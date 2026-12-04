/*
 * The tuner's edits over the draft: field commits, nudges, drags, add and remove end, restamp on the ghost
 * handle, undo and redo, plus the message row and the stop a request was held at. Every change goes
 * through `lineTune`, so it is clamped and the lines left alone stay the file's own. A drag, and a burst
 * of nudges on one control, fold into the one undo step their first edit pushed. Times arriving from the
 * view are play time; the draft takes file time (play time plus the offset).
 */

// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MutableRefObject } from "react";

// -- Utils Imports --
import { clearEnd, dropStep, redo, stampLabel, stampRow, undo } from "../../../../lib/lyrics/draftModel";
import { fileStamp } from "../../../../state/lyrics/timing";
import {
  burstStep,
  defaultEnd,
  lineSpan,
  tuneEnd,
  tuneStart,
  typeStart,
} from "../../../../state/lyrics/lineTune";
import { frameLatest } from "./frameLatest";
import { arrowStep, signedSeconds } from "./fieldModel";
import { STOP_WHY } from "./stopWhy";

// -- Type Imports --
import type { DraftModel, UndoStep } from "../../../../lib/lyrics/draftModel";
import type { Bound, Burst, Tuned } from "../../../../state/lyrics/lineTune";
import type { LyricsTransport } from "../useLyricsTransport";
import type { Edge } from "./fieldModel";

// -- i18n Imports --
import { useLocale, useT } from "../../../../i18n";

/** The message row: a calm note, a warn when a request was held, an error for text that is not a time. */
export interface TunerMsg {
  tone: "ok" | "warn" | "err";
  text: string;
  /** Offers an Undo button beside the text. */
  undoable: boolean;
}

/** The bound a request was held at, in play time, and the edge that ran into it. */
export interface TunerStop {
  edge: Edge;
  bound: Bound;
}

/** Where a nudge came from: a button, a field's arrow keys, or a focused handle. */
export type NudgeSource = "button" | "field" | "handle";

/** Asks the End field to take focus once it exists; the field clears the ask when it takes it. */
export interface FocusAsk {
  field: Edge;
}

export interface TunerEdits {
  msg: TunerMsg | null;
  stop: TunerStop | null;
  focusAsk: FocusAsk | null;
  clearFocusAsk: () => void;
  /** The model the tuner last wrote, so the view can tell an outside edit from its own. */
  owned: MutableRefObject<DraftModel | null>;
  /** Set while a press on Undo or Redo is under way: a field holding typed text reverts it on blur. */
  discard: MutableRefObject<boolean>;
  dragStart: (edge: Edge) => void;
  drag: (edge: Edge, playMs: number) => void;
  dragEnd: () => void;
  commit: (edge: Edge, playMs: number) => void;
  nudge: (edge: Edge, deltaMs: number, source: NudgeSource) => void;
  addEnd: () => void;
  removeEnd: () => void;
  stampHere: () => void;
  undo: () => void;
  redo: () => void;
  invalid: (example: string) => void;
  clearMsg: () => void;
  /** Forgets the stop, the message and any burst: the bound line changed. */
  reset: () => void;
  onHandleKey: (edge: Edge, event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * The edits the tuner makes on draft row `row` (null with no line), through `patch`. `carried` are word
 * times held outside the file, as offsets from the start, that a start move must keep inside the line.
 */
export function useTunerEdits({
  row,
  durationMs,
  carried,
  rtl,
  patch: rawPatch,
  transport,
  refocus,
}: {
  row: number | null;
  durationMs: number;
  carried: readonly number[];
  rtl: boolean;
  patch: (edit: (model: DraftModel) => DraftModel) => void;
  transport: LyricsTransport;
  refocus: () => void;
}): TunerEdits {
  const t = useT();
  const locale = useLocale();
  const owned = useRef<DraftModel | null>(null);
  const discard = useRef(false);
  const patch = (edit: (model: DraftModel) => DraftModel) =>
    rawPatch((m) => {
      owned.current = edit(m);
      return owned.current;
    });
  const [msg, setMsg] = useState<TunerMsg | null>(null);
  const [stop, setStop] = useState<TunerStop | null>(null);
  const [focusAsk, setFocusAsk] = useState<FocusAsk | null>(null);
  const burst = useRef<Burst | null>(null);
  // The running drag: its edge, the step its first edit pushed, and the edge's value before it began.
  const gesture = useRef<{ edge: Edge; step: UndoStep | null; from?: number | null } | null>(null);

  const tuneOf = (edge: Edge) => (edge === "start" ? tuneStart : tuneEnd);

  // The edge's stamp in the model, file time; null with none.
  const valueOf = (m: DraftModel, edge: Edge): number | null => {
    if (row == null) return null;
    const span = lineSpan(m, row, durationMs);
    return edge === "start" ? span.startMs : span.openRun ? null : span.endMs;
  };

  // Shows where an edit landed: the stop and why, else the move or the dropped end.
  const report = (
    edge: Edge,
    after: DraftModel,
    held: Bound | null,
    note: { moved?: number; dropped?: boolean } = {},
  ) => {
    const off = after.offsetMs;
    setStop(held ? { edge, bound: { ...held, ms: held.ms - off, at: held.at - off } } : null);
    const value = valueOf(after, edge);
    const time = value == null ? "" : stampLabel(value - off);
    if (held) {
      const why = t(STOP_WHY[held.why]).toLocaleLowerCase(locale);
      setMsg({ tone: "warn", text: t((d) => d.lyricsEditor.tuneHeld, { time, why }), undoable: false });
    } else if (note.dropped) {
      setMsg({ tone: "ok", text: t((d) => d.lyricsEditor.tuneEndRemoved), undoable: true });
    } else if (note.moved != null) {
      const what = edge === "start" ? t((d) => d.lyricsEditor.tuneStartName) : t((d) => d.lyricsEditor.tuneEndName);
      const delta = signedSeconds(note.moved, locale);
      setMsg({ tone: "ok", text: t((d) => d.lyricsEditor.tuneMoved, { what, time, delta }), undoable: false });
    } else {
      setMsg(null);
    }
  };

  const dragTo = (edge: Edge, playMs: number) => {
    if (row == null) return;
    patch((m) => {
      const g = gesture.current;
      if (!g) return m;
      if (g.from === undefined) g.from = valueOf(m, edge);
      const r = tuneOf(edge)(m, row, Math.round(playMs + m.offsetMs), { durationMs, merge: g.step, held: carried });
      if (r.step) g.step = r.step;
      report(edge, r.model, r.stop);
      return r.model;
    });
  };
  const dragRef = useRef(dragTo);
  dragRef.current = dragTo;
  const [frame] = useState(() => frameLatest<{ edge: Edge; ms: number }>((v) => dragRef.current(v.edge, v.ms)));
  useEffect(() => frame.cancel, [frame]);

  const commit = (edge: Edge, playMs: number) => {
    if (row == null) return;
    patch((m) => {
      burst.current = null;
      const file = Math.round(playMs + m.offsetMs);
      const r: Tuned & { endDropped?: boolean } =
        edge === "start"
          ? typeStart(m, row, file, { durationMs, held: carried })
          : tuneEnd(m, row, file, { durationMs, held: carried });
      report(edge, r.model, r.stop, { dropped: r.endDropped });
      return r.model;
    });
  };

  const nudge = (edge: Edge, deltaMs: number, source: NudgeSource) => {
    if (row == null) return;
    const key = `${source}-${edge}`;
    const now = performance.now();
    patch((m) => {
      const cur = valueOf(m, edge);
      if (cur == null) return m;
      const merge = burstStep(burst.current, key, row, now, m);
      const r = tuneOf(edge)(m, row, cur + deltaMs, { durationMs, merge, held: carried });
      const step = r.step ?? merge;
      burst.current = step ? { key, row, at: now, step } : null;
      report(edge, r.model, r.stop, { moved: deltaMs });
      return r.model;
    });
  };

  const addEnd = () => {
    if (row == null) return;
    let added = false;
    patch((m) => {
      burst.current = null;
      const ms = defaultEnd(m, row, durationMs);
      if (ms == null) return m;
      const r = tuneEnd(m, row, ms, { durationMs, held: carried });
      added = r.model !== m;
      report("end", r.model, r.stop);
      return r.model;
    });
    if (added) setFocusAsk({ field: "end" });
  };

  const removeEnd = () => {
    if (row == null) return;
    patch((m) => {
      burst.current = null;
      return clearEnd(m, row);
    });
    setStop(null);
    setMsg(null);
  };

  // The ghost start handle: stamps the line at the play head and leaves the highlight where it is.
  const stampHere = () => {
    if (row == null) return;
    const head = transport.positionMs();
    patch((m) => stampRow(m, row, fileStamp(head, m.offsetMs), row));
  };

  const step = (back: boolean) => {
    burst.current = null;
    patch(back ? undo : redo);
    setStop(null);
    setMsg({
      tone: "ok",
      text: back ? t((d) => d.lyricsEditor.tuneUndone) : t((d) => d.lyricsEditor.tuneRedone),
      undoable: false,
    });
  };

  const onHandleKey = (edge: Edge, event: KeyboardEvent<HTMLElement>) => {
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
      event.preventDefault();
      step(key === "z" && !event.shiftKey);
      return;
    }
    const move = arrowStep(event, "horizontal");
    if (move != null) {
      event.preventDefault();
      nudge(edge, rtl ? -move : move, "handle");
      return;
    }
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      refocus();
    }
  };

  return {
    msg,
    stop,
    focusAsk,
    clearFocusAsk: () => setFocusAsk(null),
    owned,
    discard,
    dragStart: (edge) => {
      burst.current = null;
      gesture.current = { edge, step: null };
    },
    drag: (edge, ms) => frame.push({ edge, ms }),
    dragEnd: () => {
      frame.flush();
      const g = gesture.current;
      gesture.current = null;
      if (!g?.step) return;
      // Let go where it began: the drag leaves no step.
      let back = false;
      patch((m) => {
        back = valueOf(m, g.edge) === g.from;
        return back ? dropStep(m, g.step) : m;
      });
      if (back) {
        setStop(null);
        setMsg(null);
      }
    },
    commit,
    nudge,
    addEnd,
    removeEnd,
    stampHere,
    undo: () => step(true),
    redo: () => step(false),
    invalid: (example) =>
      setMsg({ tone: "err", text: t((d) => d.lyricsEditor.tuneNotTime, { time: example }), undoable: false }),
    clearMsg: () => setMsg(null),
    reset: () => {
      burst.current = null;
      setStop(null);
      setMsg(null);
      setFocusAsk(null);
    },
    onHandleKey,
  };
}
