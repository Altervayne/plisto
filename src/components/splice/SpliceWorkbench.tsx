// -- Framework Imports --
import { useCallback, useEffect, useState } from "react";

// -- Component Imports --
import { CenteredStage } from "../common/CenteredStage";
import { QuietButton } from "../common/QuietButton";
import { ProgressLine } from "../scan/ProgressLine";
import { StaffSpinner } from "../scan/StaffSpinner";
import { WorkbenchHeader } from "./WorkbenchHeader";
import { SplitBody } from "./SplitBody";
import { TrimBody } from "./TrimBody";
import { TrimUnavailable } from "./TrimReplaceStage";

// -- State Imports --
import { useAppStore, useOfflineRoots, useRoots, useTrack } from "../../state/store";
import { appLibraryHold as libraryHold } from "../../state/player/appLibraryHold";
import { showFileWriteBusy } from "../../state/fileWrites/store";
import { closeEditor, editorGuard } from "../../state/trackEditor/editorGuard";

// -- IPC Imports --
import { createAnalyzeChannel, getTracksByIds, spliceAnalyze } from "../../lib/ipc";

// -- Utils Imports --
import { analysisStale, reachBlock } from "../../lib/trimReplace";

// -- Type Imports --
import type { AnalyzeProgress, WaveformAnalysis } from "../../types";
import type { ReplaceExpect } from "../../lib/trimReplace";
import type { TrimSource } from "./useTrimReplaceFlow";
import type { ToolSession } from "../../state/shell/store";
import type { EditorEdit, EditorRun } from "../../state/trackEditor/editorGuard";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SpliceWorkbench.module.css";

/** Which screen shows: the analysis job on open, its failure, or the workbench itself. */
type Phase = "opening" | "open-error" | "editing";

/** The silence-detection defaults the analysis seeds with; the knobs to tune them arrive later. */
const DEFAULT_THRESHOLD_DB = -50;
const DEFAULT_MIN_SILENCE_SECS = 1;

/** The fixed analysis resolution, in buckets per second, clamped so short and long files both draw. */
const BUCKETS_PER_SEC = 20;
const MIN_BUCKETS = 2000;
const MAX_BUCKETS = 10000;

/** The bucket count for a file of `durationSecs`, at a fixed density clamped to a sane range. */
function bucketCount(durationSecs: number | null): number {
  const raw = Math.round((durationSecs ?? 0) * BUCKETS_PER_SEC);
  return Math.min(MAX_BUCKETS, Math.max(MIN_BUCKETS, raw));
}

/**
 * The splice workbench: the Track Editor destination's surface, built on the album pane's
 * breadcrumb-over-body chassis. One shared shell serves both verbs, each with its own body: the
 * splitter's cut surface or the cropper's stub. On mount it analyzes the source into a waveform that
 * drives the body; the session outlives navigating off the destination, so analysis runs once per file,
 * and again after a finished trim or undo, or on Reread. The library pause keys on `active`, the
 * destination's visibility, not the mount. Every close goes through the editor guard, which the body
 * tells about its unsaved edit and its running write.
 */
export function SpliceWorkbench({ session, active }: { session: ToolSession; active: boolean }) {
  const t = useT();
  const { verb, seq } = session;
  const trackId = session.source.kind === "track" ? session.source.trackId : -1;
  const track = useTrack(trackId);
  const roots = useRoots();
  const offlineRootIds = useOfflineRoots();

  const [phase, setPhase] = useState<Phase>("opening");
  const [analysis, setAnalysis] = useState<WaveformAnalysis | null>(null);
  const [progress, setProgress] = useState<AnalyzeProgress | null>(null);
  // Bumped to reread the file; `reading` covers the reread.
  const [analysisRun, setAnalysisRun] = useState(0);
  const [reading, setReading] = useState(false);
  // The row's size and mtime when the analysis was taken, to tell when the file changed since.
  const [expect, setExpect] = useState<ReplaceExpect | null>(null);
  // The store's row at that moment when it still lagged the file, and whether the last reread failed.
  const [lagging, setLagging] = useState<ReplaceExpect | null>(null);
  const [rereadFailed, setRereadFailed] = useState(false);

  // The guard blocks a switch while a write runs; should the session end anyway, the write goes on and
  // the app-wide busy pill says so. The release clears only this session's edit and running state.
  useEffect(
    () => () => {
      editorGuard.release(seq);
      if (libraryHold.busy()) showFileWriteBusy();
    },
    [seq],
  );

  // The body reports an unsaved hand edit and a running write, stamped with this session.
  const onEdit = useCallback((edit: EditorEdit | null) => editorGuard.publishEdit(seq, edit), [seq]);
  const onRunning = useCallback((run: EditorRun | null) => editorGuard.publishRunning(seq, run), [seq]);

  // A failed first read lets the same file and verb open again as a fresh session.
  useEffect(() => {
    if (phase === "open-error") editorGuard.publishFailed(seq);
  }, [phase, seq]);

  // The analysis, once per mounted session and again on each reread. The source outlives navigating
  // off the destination, so this never re-runs while the editor is merely hidden. Only the first read
  // fails to the open error; a failed reread keeps the body and what it showed, and blocks the replace.
  useEffect(() => {
    // Per-run cancel flag: the cleanup sets it, so a resolving analysis never touches a torn-down
    // workbench. A ref would leak across StrictMode's setup/cleanup/setup and swallow the second run.
    let cancelled = false;
    const first = analysisRun === 0;

    // Resolve the source once, non-reactively: a tag edit repatches the row, and depending on it
    // would re-run the analysis.
    const stored = useAppStore.getState().tracks.find((r) => r.id === trackId);
    if (first && !stored) {
      closeEditor();
      return;
    }

    const channel = createAnalyzeChannel((tick) => {
      if (!cancelled) setProgress(tick);
    });
    // A reread asks the back end for the row: the store may not have caught up with the write yet.
    const read = async () => {
      const row = first ? stored : (await getTracksByIds([trackId]))[0];
      if (!row) throw new Error("track not in the library");
      const result = await spliceAnalyze(
        row.source_path,
        bucketCount(row.duration_secs),
        DEFAULT_THRESHOLD_DB,
        DEFAULT_MIN_SILENCE_SECS,
        channel,
      );
      return { row, result };
    };
    void read()
      .then(({ row, result }) => {
        if (cancelled) return;
        const fresh = { sizeBytes: row.size_bytes, mtime: row.mtime };
        const now = useAppStore.getState().tracks.find((r) => r.id === trackId);
        setAnalysis(result);
        setExpect(fresh);
        setLagging(now && analysisStale(fresh, now) ? { sizeBytes: now.size_bytes, mtime: now.mtime } : null);
        setRereadFailed(false);
        setPhase("editing");
      })
      .catch(() => {
        if (cancelled) return;
        if (first) setPhase("open-error");
        else setRereadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setReading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [trackId, analysisRun]);

  // The library pause, keyed on the destination's visibility rather than the mount. A preview clears
  // the sink, so reopening the source is what brings the library back; a resume alone would play silence.
  useEffect(() => {
    if (!active) return;
    libraryHold.enter("trackEditor");
    return () => libraryHold.leave("trackEditor");
  }, [active]);

  const reread = useCallback(() => {
    setReading(true);
    setAnalysisRun((n) => n + 1);
  }, []);

  // A finished trim or undo rewrote the file: reread it, and seat the library back at the start if it
  // sat on this track, since the old position no longer points at the same audio.
  const onRewritten = useCallback(() => {
    libraryHold.fileRewritten(trackId);
    reread();
  }, [trackId, reread]);

  // The row moved on since the analysis (a tag save, a rescan, an undo from Kept backups), or a reread
  // failed: saving is blocked until a reread succeeds.
  const moved = track != null && expect != null && analysisStale(expect, track, lagging);
  const stale = verb === "trim" && (rereadFailed || moved);
  const source: TrimSource = {
    expect,
    stale,
    rereadFailed,
    reading,
    onRewritten,
    onReread: reread,
    onHold: libraryHold.hold,
    busy: libraryHold.busy,
  };

  if (phase === "opening") {
    const value =
      progress && progress.total_frames > 0
        ? progress.done_frames / progress.total_frames
        : null;
    return (
      <div className={styles.view}>
        <CenteredStage>
          <div className={styles.centered}>
            <StaffSpinner />
            <h1 className={styles.title}>{t((d) => d.splice.reading)}</h1>
            <ProgressLine value={value} />
            <div className={styles.foot}>
              <QuietButton onClick={closeEditor}>{t((d) => d.splice.cancel)}</QuietButton>
            </div>
          </div>
        </CenteredStage>
      </div>
    );
  }

  // A trim that cannot reach its file says why, with the way back; anything else is the plain error.
  const reach = verb === "trim" && track ? reachBlock(track, roots, offlineRootIds) : null;
  if (phase === "open-error" && track && reach) {
    return (
      <div className={styles.view}>
        <WorkbenchHeader verb={verb} filename={track.filename} ext={track.ext} onBack={closeEditor} />
        <TrimUnavailable block={reach} onBack={closeEditor} />
      </div>
    );
  }

  if (phase === "open-error" || !track || !analysis) {
    return (
      <div className={styles.view}>
        <CenteredStage>
          <div className={styles.centered}>
            <p className={styles.error}>{t((d) => d.splice.openError)}</p>
            <QuietButton onClick={closeEditor}>{t((d) => d.splice.close)}</QuietButton>
          </div>
        </CenteredStage>
      </div>
    );
  }

  return (
    <div className={styles.view}>
      <WorkbenchHeader verb={verb} filename={track.filename} ext={track.ext} onBack={closeEditor} />
      {rereadFailed && !reading ? (
        <p className={styles.rereadError} role="alert">
          {t((d) => d.fileWrites.trim.rereadFailed)}{" "}
          <button type="button" className={styles.link} onClick={reread}>
            {t((d) => d.fileWrites.trim.rereadRetry)}
          </button>
        </p>
      ) : null}
      {verb === "split" ? (
        <SplitBody
          analysis={analysis}
          path={track.source_path}
          ext={track.ext}
          onEdit={onEdit}
          onRunning={onRunning}
          onRequestClose={closeEditor}
        />
      ) : (
        <TrimBody
          analysis={analysis}
          path={track.source_path}
          name={track.filename}
          ext={track.ext}
          trackId={trackId}
          source={source}
          onEdit={onEdit}
          onRunning={onRunning}
          onRequestClose={closeEditor}
        />
      )}
    </div>
  );
}
