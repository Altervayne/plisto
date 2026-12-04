/*
 * What the tuner draws for one line, from the draft, in play time (the file's stamp minus the offset): the
 * line's span, whether it can take an end, the ghost handles of an unstamped line or an open run, the
 * neighbours that bound it, and the faint ticks of every other stamp. Pure, so the strip and the fields
 * read one source and a render count stays one per edit.
 */

// -- Utils Imports --
import { endOf, isGapLine, lyricRows } from "../../../../lib/lyrics/draftModel";
import { endBounds, lineSpan } from "../../../../state/lyrics/lineTune";

// -- Type Imports --
import type { DraftModel } from "../../../../lib/lyrics/draftModel";

/** How far past its start an open run is framed, so a line that runs to the song end still fits a window. */
const OPEN_RUN_FRAME_MS = 3500;

/** The previous line's stamp that bounds a start, and whether it is an end or a start. */
export interface PrevBound {
  at: number;
  why: "prevEnd" | "prevStart";
}

/** One line as the tuner draws it. */
export interface TunerView {
  startMs: number | null;
  /** The line's own end, null with none. */
  endMs: number | null;
  /** Where an end-less line stops sounding: the next stamp or the song end. */
  runEndMs: number | null;
  openRun: boolean;
  /** Whether the line can take an end at all (not a gap, not a line with several stamps). */
  canEnd: boolean;
  gap: boolean;
  prev: PrevBound | null;
  nextMs: number | null;
  /** Every other stamp, as faint ticks. */
  marks: number[];
}

// Every stamp in the song but the row's own start and its end's.
function otherStamps(model: DraftModel, row: number, offsetMs: number): number[] {
  const rows = lyricRows(model);
  const end = endOf(model, row);
  const out: number[] = [];
  for (const i of rows) {
    if (i === end) continue;
    const { stamps } = model.entries[i].line;
    for (let k = i === rows[row] ? 1 : 0; k < stamps.length; k++) out.push(stamps[k] - offsetMs);
  }
  return out;
}

/** The view of draft row `row`. An unstamped row has no span; `durationMs` is the song length, 0 if unknown. */
export function tunerView(model: DraftModel, row: number, durationMs: number): TunerView {
  const { offsetMs } = model;
  const play = (ms: number | null) => (ms == null ? null : ms - offsetMs);
  const span = lineSpan(model, row, durationMs);
  const line = model.entries[lyricRows(model)[row]]?.line;
  return {
    startMs: play(span.startMs),
    endMs: span.openRun ? null : play(span.endMs),
    runEndMs: span.openRun ? play(span.endMs) : null,
    openRun: span.openRun,
    canEnd: endBounds(model, row, durationMs) != null,
    gap: line ? isGapLine(line) : false,
    prev: span.prev ? { at: span.prev.at - offsetMs, why: span.prev.why } : null,
    nextMs: play(span.nextMs),
    marks: otherStamps(model, row, offsetMs),
  };
}

/**
 * The span a fit frames: the line from its start to its end, or to 3.5 s past the start for a line with
 * none or a run that goes on. Null for an unstamped line.
 */
export function fitSpanOf(view: TunerView): { startMs: number; endMs: number } | null {
  if (view.startMs == null) return null;
  const open = view.startMs + OPEN_RUN_FRAME_MS;
  const to = view.endMs ?? Math.min(view.runEndMs ?? open, open);
  return { startMs: view.startMs, endMs: Math.max(to, view.startMs) };
}
