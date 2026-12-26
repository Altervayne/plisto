/*
 * The tag-write sheet's phase machine (confirm, running, sampled, results, undoing, undone) as a pure reducer. It
 * holds no React and no backend, so every transition is tested on its own; the grouping of a preview or
 * a summary lives in stampShape.
 */

// -- Utils Imports --
import { isNothingToWrite, mergeRetry, skippedCount, summaryFromEvents, writtenOf } from "./stampShape";
import type { FlowSummary, TrackLookup } from "./stampShape";

// -- Type Imports --
import type { StampEvent, StampFilePlan, StampMode, StampOutcome, StampPreview } from "../types";

// -- Phase machine --

/** `sampled` is the pause after a library write's first file, before the rest is written. */
export type StampPhase = "confirm" | "running" | "sampled" | "results" | "undoing" | "undone";

/** Whether the preview is still loading, ready to confirm, or could not be built. */
export type PreviewState = "loading" | "ready" | "failed";

/** What a run is doing: the first write (all of it, or its sample), the rest after a sample, a retry, or an undo. */
export type RunMode = "stamp" | "sample" | "rest" | "retry" | "undo";

/** Why a batch call was rejected, for the line the sheet shows. */
export type FlowError = "busy" | "failed" | "restFailed";

/** The live counters of a run. File events fold in one at a time. */
export interface RunProgress {
  mode: RunMode;
  total: number;
  done: number;
  written: number;
  skipped: number;
  failed: number;
  stopping: boolean;
  /** The tracks a retry sends, so its summary can be folded into the batch. */
  retried: number[];
  /** The track of the latest file event, for a run that has no plan to name its files. */
  lastTrackId: number | null;
}

export interface FlowState {
  phase: StampPhase;
  preview: StampPreview | null;
  previewState: PreviewState;
  run: RunProgress | null;
  /** The write's outcome, with retries folded in. Kept after an undo so the sheet can still name it. */
  summary: FlowSummary | null;
  /** The undo's outcome. */
  undone: FlowSummary | null;
  /** Whether the batch id is real. Without it Retry and Undo have nothing to address. */
  batchKnown: boolean;
  /** The token of the run in flight or last run; events and results of any other run are dropped. */
  runId: number;
  /** The undo confirm is open over the results. */
  undoAsk: boolean;
  /** Files an undo opened straight from Settings covers, before any summary of the write exists. */
  undoCount: number | null;
  /** An export holds the library now, so a write must wait. Live, unlike the preview's snapshot of it. */
  exportHeld: boolean;
  /** Counts the previews asked for, so a refresh runs the load again. */
  previewRun: number;
  /** Set while the results stand on file events alone, the call having returned without a finished event. */
  provisional: { before: FlowSummary | null } | null;
  /** Only the sample of a library write has been written, so the rest is still to come. */
  sampleOnly: boolean;
  error: FlowError | null;
  /** What the backend said when a call failed, shown under the error line. */
  errorDetail: string | null;
}

export type FlowAction =
  | { type: "previewLoaded"; preview: StampPreview }
  | { type: "previewFailed" }
  | { type: "exportChanged"; held: boolean }
  | { type: "runRequested"; runId: number }
  | { type: "restRequested"; runId: number }
  | { type: "retryRequested"; trackIds: number[]; runId: number }
  | { type: "undoOpened"; batchId: number; files: number }
  | { type: "undoAsked" }
  | { type: "undoDismissed" }
  | { type: "undoRequested"; runId: number }
  | { type: "stopRequested" }
  | { type: "event"; runId: number; event: StampEvent }
  | { type: "settled"; runId: number; events: StampEvent[]; batchId: number | null; lookup?: TrackLookup }
  | { type: "callFailed"; runId: number; error: FlowError; detail?: string };

export const initialFlow: FlowState = {
  phase: "confirm",
  preview: null,
  previewState: "loading",
  run: null,
  summary: null,
  undone: null,
  undoAsk: false,
  undoCount: null,
  batchKnown: false,
  runId: 0,
  exportHeld: false,
  previewRun: 0,
  provisional: null,
  sampleOnly: false,
  error: null,
  errorDetail: null,
};

/** A fresh counter set. A first write starts with the files the preview already left alone. */
function startRun(mode: RunMode, total: number, skipped: number, retried: number[] = []): RunProgress {
  return { mode, total, done: 0, written: 0, skipped, failed: 0, stopping: false, retried, lastTrackId: null };
}

/** Folds one file outcome into the counters. A reverted file counts as written work done. */
function countOutcome(run: RunProgress, outcome: StampOutcome): RunProgress {
  if (outcome === "written" || outcome === "reverted") return { ...run, written: run.written + 1 };
  if (outcome === "failed") return { ...run, failed: run.failed + 1 };
  return { ...run, skipped: run.skipped + 1 };
}

/** The file a library write tries first, or null when the preview has no sample step. */
export function sampleOf(preview: StampPreview): StampFilePlan | null {
  if (preview.sampleTrackId == null || preview.files.length < 2) return null;
  return preview.files.find((file) => file.trackId === preview.sampleTrackId) ?? null;
}

/** What the confirm's write button asks the backend for: the sample alone when there is one, else everything. */
export function writeMode(preview: StampPreview): StampMode {
  const sample = sampleOf(preview);
  return sample ? { kind: "sample", trackId: sample.trackId } : { kind: "all" };
}

/** The files a run of `mode` writes, in the order it takes them. A retry or an undo has no plan of its own. */
export function runPlan(preview: StampPreview, mode: RunMode): StampFilePlan[] {
  const sample = sampleOf(preview);
  if (mode === "sample") return sample ? [sample] : [];
  if (mode === "rest") return preview.files.filter((file) => file.trackId !== sample?.trackId);
  return mode === "stamp" ? preview.files : [];
}

/** Whether the first file of a library write is the one that was written: the pause only follows a good sample. */
function sampleWritten(preview: StampPreview | null, summary: FlowSummary): boolean {
  const id = preview?.sampleTrackId;
  return id != null && writtenOf(summary).some((track) => track.trackId === id);
}

/** Whether the confirm may start a write: a ready preview with files, room for the copies and no export holding the lock. */
export function canWrite(state: FlowState): boolean {
  const preview = state.preview;
  return (
    state.phase === "confirm" &&
    state.previewState === "ready" &&
    state.error == null &&
    preview != null &&
    !preview.exportRunning &&
    !state.exportHeld &&
    preview.spaceShort.length === 0 &&
    !isNothingToWrite(preview)
  );
}

/** Whether the pause after a sample may go on to the rest: the batch is known and no export holds the lock. */
export function canWriteRest(state: FlowState): boolean {
  return state.phase === "sampled" && state.batchKnown && !state.exportHeld;
}

/** Whether Retry may be offered: the batch has a real id. */
export function canRetry(state: FlowState): boolean {
  return state.batchKnown;
}

/** Whether Undo may be offered: the batch has a real id and wrote files. */
export function canUndo(state: FlowState): boolean {
  return state.batchKnown && undoTotal(state) > 0;
}

/** How many files an undo of the current batch covers. */
export function undoTotal(state: FlowState): number {
  return writtenOf(state.summary).length || state.undoCount || 0;
}

/**
 * Where a finished run lands while the rest of a library write may still be pending: a sample, or a retry of
 * it, that wrote the sample goes back to the pause; anything else shows the results.
 */
function afterFirstFile(state: FlowState, mode: RunMode, summary: FlowSummary): Pick<FlowState, "phase" | "sampleOnly"> {
  const pending = mode === "sample" || (mode === "retry" && state.sampleOnly);
  return { phase: pending && sampleWritten(state.preview, summary) ? "sampled" : "results", sampleOnly: pending };
}

/** The "stopped after i of n" counts. A rest run adds the sample written before it to its own. */
export function stoppedAt(state: FlowState): { i: number; n: number } {
  const { run, preview } = state;
  if (run?.mode === "rest" && preview) return { i: run.done + 1, n: preview.files.length };
  return { i: run?.done ?? 0, n: run?.total ?? 0 };
}

/** Whether a run's summary joins the batch before it instead of replacing it. */
function foldsInto(mode: RunMode): boolean {
  return mode === "retry" || mode === "rest";
}

/** The finished event that arrived after its results were built from file events: it replaces them. */
function lateFinish(state: FlowState, summary: FlowSummary): FlowState {
  const { run, provisional } = state;
  if (!run || !provisional) return state;
  if (run.mode === "undo") return { ...state, phase: "undone", undone: summary, batchKnown: true, provisional: null };
  const merged = foldsInto(run.mode) && provisional.before ? mergeRetry(provisional.before, summary, run.retried) : summary;
  return { ...state, ...afterFirstFile(state, run.mode, merged), summary: merged, batchKnown: true, provisional: null };
}

/** Whether a run is in flight, so the sheet must stay open and offer its way out. */
export function isBusy(state: FlowState): boolean {
  return state.phase === "running" || state.phase === "undoing";
}

/** The phase machine. A transition that does not fit the current phase leaves the state alone. */
export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case "previewLoaded":
      if (state.phase !== "confirm") return state;
      return { ...state, preview: action.preview, previewState: "ready" };

    case "previewFailed":
      if (state.phase !== "confirm") return state;
      return { ...state, previewState: "failed" };

    case "exportChanged": {
      if (action.held === state.exportHeld) return state;
      // The preview was taken while the export held the lock, so when it ends the confirm asks again.
      if (!action.held && state.phase === "confirm") {
        return { ...state, exportHeld: false, previewState: "loading", previewRun: state.previewRun + 1 };
      }
      return { ...state, exportHeld: action.held };
    }

    case "runRequested": {
      if (!canWrite(state) || !state.preview) return state;
      const { preview } = state;
      // A sample run counts its one file; the preview's skips are counted with the rest.
      const run = sampleOf(preview)
        ? startRun("sample", 1, 0)
        : startRun("stamp", preview.files.length, skippedCount(preview));
      return { ...state, phase: "running", runId: action.runId, run };
    }

    case "restRequested": {
      if (!canWriteRest(state) || !state.preview) return state;
      const { preview } = state;
      return {
        ...state,
        phase: "running",
        provisional: null,
        error: null,
        sampleOnly: false,
        runId: action.runId,
        run: startRun("rest", runPlan(preview, "rest").length, skippedCount(preview)),
      };
    }

    case "retryRequested":
      if (state.phase !== "results" || action.trackIds.length === 0) return state;
      return { ...state, phase: "running", error: null, provisional: null, runId: action.runId, run: startRun("retry", action.trackIds.length, 0, action.trackIds) };

    case "undoOpened":
      if (state.phase !== "confirm") return state;
      return {
        ...state,
        phase: "results",
        summary: { batchId: action.batchId, cancelled: false, stoppedForFailures: false, pointSaved: null, groups: [] },
        batchKnown: true,
        undoCount: action.files,
        undoAsk: true,
      };

    case "undoAsked":
      return state.phase === "results" || state.phase === "sampled" ? { ...state, undoAsk: true } : state;

    case "undoDismissed":
      return { ...state, undoAsk: false };

    case "undoRequested": {
      if (state.phase !== "results" && state.phase !== "sampled") return state;
      return {
        ...state,
        phase: "undoing",
        undoAsk: false,
        error: null,
        provisional: null,
        runId: action.runId,
        run: startRun("undo", undoTotal(state), 0),
      };
    }

    case "stopRequested":
      if (state.phase !== "running" || !state.run || state.run.stopping) return state;
      return { ...state, run: { ...state.run, stopping: true } };

    case "event":
      return action.runId === state.runId ? applyEvent(state, action.event) : state;

    case "settled":
      return action.runId === state.runId ? settle(state, action.events, action.batchId, action.lookup) : state;

    case "callFailed": {
      if (!isBusy(state) || action.runId !== state.runId) return state;
      // A first write that never ran has nothing to show but the error; the rest falls back to the pause, a retry or undo to the results.
      const mode = state.run?.mode;
      const errorDetail = action.detail ?? null;
      if (mode === "stamp" || mode === "sample") return { ...state, phase: "confirm", run: null, error: action.error, errorDetail };
      if (mode === "rest") {
        return { ...state, phase: "sampled", run: null, error: action.error === "busy" ? "busy" : "restFailed", errorDetail };
      }
      return { ...state, phase: "results", run: null, error: action.error, errorDetail };
    }
  }
}

/**
 * A call that returned without a finished event: the results are built from the file events seen so far,
 * and a finished event that still arrives replaces them.
 */
function settle(state: FlowState, events: StampEvent[], batchId: number | null, lookup?: TrackLookup): FlowState {
  const { run, preview, summary } = state;
  if (!isBusy(state) || !run) return state;
  const built = {
    batchId: summary?.batchId ?? batchId ?? 0,
    cancelled: run.stopping,
    events,
    lookup,
  };
  // A first write learns its batch from the lookup; a retry or an undo already had it.
  const batchKnown = summary ? state.batchKnown : batchId != null;
  if (run.mode === "undo") {
    const undone = summaryFromEvents({ ...built, preview: null, known: summary?.groups.flatMap((g) => g.tracks) ?? [] });
    return { ...state, phase: "undone", undone, batchKnown, provisional: { before: summary } };
  }
  if (foldsInto(run.mode) && summary) {
    // The rest names its files and skips from the preview; a retry works on the batch's own files.
    const from = run.mode === "rest" ? preview : null;
    const next = summaryFromEvents({ ...built, preview: from, known: summary.groups.flatMap((g) => g.tracks) });
    const merged = mergeRetry(summary, next, run.retried);
    return { ...state, ...afterFirstFile(state, run.mode, merged), summary: merged, batchKnown, provisional: { before: summary } };
  }
  const first = summaryFromEvents({ ...built, preview, known: [] });
  return {
    ...state,
    ...afterFirstFile(state, run.mode, first),
    summary: first,
    batchKnown,
    provisional: { before: null },
  };
}

function applyEvent(state: FlowState, event: StampEvent): FlowState {
  if (state.provisional && state.run && event.kind === "finished") return lateFinish(state, event.summary);
  if (!isBusy(state) || !state.run) return state;
  const run = state.run;
  if (event.kind === "started") return { ...state, run: { ...run, total: event.total } };
  if (event.kind === "file") {
    const counted = countOutcome(run, event.outcome);
    return { ...state, run: { ...counted, done: Math.max(run.done, event.index + 1), lastTrackId: event.trackId } };
  }
  if (state.phase === "undoing") return { ...state, phase: "undone", undone: event.summary, batchKnown: true };
  const summary =
    foldsInto(run.mode) && state.summary ? mergeRetry(state.summary, event.summary, run.retried) : event.summary;
  return { ...state, ...afterFirstFile(state, run.mode, summary), summary, batchKnown: true };
}
