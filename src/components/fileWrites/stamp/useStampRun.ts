// -- Framework Imports --
import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, MutableRefObject } from "react";

// -- State Imports --
import { useAppStore } from "../../../state/store";
import { useFileWritesStore } from "../../../state/fileWrites/store";

// -- Utils Imports --
import { canRetry, canUndo, canWrite, canWriteRest, runPlan, undoTotal, writeMode } from "../../../lib/stampFlow";
import type { FlowAction, FlowState } from "../../../lib/stampFlow";
import { retryIds } from "../../../lib/stampShape";
import { busyKind } from "../../../lib/busyError";
import { createStampChannel, lastFileWrite, stampCancel, stampRetry, stampRun, stampUndo } from "../../../lib/ipc";

// -- Type Imports --
import type { StampEvent, TrackRef } from "../../../types";
import type { Channel } from "@tauri-apps/api/core";

/** Names a track the batch never listed, from the library, for results built from file events alone. */
export function libraryLookup(trackId: number): TrackRef | undefined {
  const row = useAppStore.getState().tracks.find((r) => r.id === trackId);
  if (!row) return undefined;
  return { trackId, title: row.title_edit ?? row.raw_title ?? row.filename, relPath: row.source_path, rootLabel: null };
}

/** How long after a batch call resolves its finished event may still be on the way. */
const SETTLE_MS = 2000;

/** What the sheet's buttons run: the first write, the rest after a sample, a retry, an undo and a stop. */
export interface StampRunActions {
  write: () => void;
  writeRest: () => void;
  retry: (tracks: TrackRef[]) => void;
  undo: () => void;
  stop: () => void;
  /** Set once an undo is confirmed, so the confirm's close can tell a confirm from a cancel. */
  confirmedUndo: MutableRefObject<boolean>;
}

/**
 * Runs the sheet's batch calls and feeds their events to the phase machine. Each run takes a token, and
 * anything a run reports after another has begun is dropped; a call that returns without a finished event
 * settles on the file events seen.
 */
export function useStampRun(
  state: FlowState,
  dispatch: Dispatch<FlowAction>,
  busyRef: MutableRefObject<boolean>,
): StampRunActions {
  const startRun = useFileWritesStore((s) => s.startRun);
  const setRunDone = useFileWritesStore((s) => s.setRunDone);

  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );

  // The file events of the run in flight, kept to build results if its finished event never comes.
  const seen = useRef<StampEvent[]>([]);
  const token = useRef(0);
  const run = useCallback(
    (runId: number, call: (channel: Channel<StampEvent>) => Promise<void>, firstWrite: boolean) => {
      if (settle.current) clearTimeout(settle.current);
      seen.current = [];
      const channel = createStampChannel((event) => {
        if (runId !== token.current) return;
        if (event.kind === "file") {
          seen.current.push(event);
          setRunDone(event.index + 1);
        }
        dispatch({ type: "event", runId, event });
      });
      call(channel).then(
        () => {
          // The finished event rides the channel. A call that returns without one settles on the files seen;
          // a finished event that still arrives replaces those results.
          settle.current = setTimeout(async () => {
            if (!busyRef.current || runId !== token.current) return;
            // A first write has no batch id yet; the latest write names it.
            const batchId = firstWrite ? await lastFileWrite().then((l) => l?.batchId ?? null, () => null) : null;
            if (runId !== token.current) return;
            dispatch({ type: "settled", runId, events: [...seen.current], batchId, lookup: libraryLookup });
          }, SETTLE_MS);
        },
        (error: unknown) =>
          dispatch({
            type: "callFailed",
            runId,
            error: busyKind(error) === "fileWrite" ? "busy" : "failed",
            detail: String(error),
          }),
      );
    },
    [dispatch, busyRef, setRunDone],
  );

  const write = () => {
    const { preview } = state;
    if (!preview || !canWrite(state)) return;
    const runId = ++token.current;
    const mode = writeMode(preview);
    startRun("stamp", mode.kind === "sample" ? 1 : preview.files.length);
    dispatch({ type: "runRequested", runId });
    run(runId, (channel) => stampRun(preview.previewId, mode, channel), true);
  };

  const batchId = state.summary?.batchId ?? null;
  const writeRest = () => {
    const { preview } = state;
    if (!preview || batchId == null || !canWriteRest(state)) return;
    const runId = ++token.current;
    startRun("stamp", runPlan(preview, "rest").length);
    dispatch({ type: "restRequested", runId });
    run(runId, (channel) => stampRun(preview.previewId, { kind: "rest", batchId }, channel), false);
  };

  const retryOk = canRetry(state);
  const retry = useCallback(
    (tracks: TrackRef[]) => {
      if (batchId == null || !retryOk) return;
      const ids = retryIds(tracks);
      const runId = ++token.current;
      startRun("stamp", ids.length);
      dispatch({ type: "retryRequested", trackIds: ids, runId });
      run(runId, (channel) => stampRetry(batchId, ids, channel), false);
    },
    [batchId, retryOk, run, startRun, dispatch],
  );

  // The confirm closes itself after a confirm too; this tells that apart from a cancel.
  const confirmedUndo = useRef(false);
  const undo = () => {
    if (batchId == null || !canUndo(state)) return;
    confirmedUndo.current = true;
    const runId = ++token.current;
    startRun("undo", undoTotal(state));
    dispatch({ type: "undoRequested", runId });
    run(runId, (channel) => stampUndo(batchId, channel), false);
  };

  const stop = () => {
    dispatch({ type: "stopRequested" });
    stampCancel().catch(() => {});
  };

  return { write, writeRest, retry, undo, stop, confirmedUndo };
}
