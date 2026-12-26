// -- Framework Imports --
import { useMemo } from "react";

// -- Icon Imports --
import { Info, TriangleAlert } from "lucide-react";

// -- Component Imports --
import { StampBanner, StampBigLine, StampCounters, StampFileList, StampLabel, StampReasonGroup } from "./StampRows";

// -- Utils Imports --
import { blockedByPlayer, skipLines, wasStopped } from "../../lib/stampShape";
import type { FlowSummary, ResultsView } from "../../lib/stampShape";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { TrackRef } from "../../types";

/**
 * The body of a finished write: the headline and tallies, what a stop left unstarted, then the failed,
 * skipped and written files. In-use and failed files carry Retry. When no restore point could be saved
 * the write never ran, and the sheet says only that.
 */
export function StampResults({
  summary,
  view,
  stoppedAt,
  restPending,
  onRetry,
}: {
  summary: FlowSummary;
  view: ResultsView;
  /** The files done and planned, for the "stopped after" line. */
  stoppedAt: { i: number; n: number };
  /** Only the sample of a library write was written. */
  restPending: boolean;
  /** Absent when the batch has no real id, so Retry is not offered. */
  onRetry: ((tracks: TrackRef[]) => void) | undefined;
}) {
  const t = useT();
  // One stable callback, so a group that did not change is not redrawn when another one does.
  const lines = useMemo(() => skipLines(view.skipped), [view.skipped]);
  const stopped = wasStopped(summary);
  const blocked = blockedByPlayer(view);
  const retry = useMemo(() => (onRetry ? (tracks: TrackRef[]) => onRetry(tracks) : undefined), [onRetry]);

  if (summary.pointSaved === false && view.written.length === 0) {
    return <StampBigLine>{t((d) => d.fileWrites.run.pointNotSaved)}</StampBigLine>;
  }

  return (
    <>
      <StampBigLine>
        {stopped
          ? t((d) => d.fileWrites.run.stoppedTitle, stoppedAt)
          : blocked > 0
            ? t((d) => d.fileWrites.run.noneInUse, { n: blocked })
            : t((d) => d.fileWrites.run.wrote, { n: view.written.length })}
      </StampBigLine>
      <StampCounters written={view.written.length} skipped={view.skippedCount} failed={view.failed.length} />

      {stopped ? (
        <>
          {summary.stoppedForFailures ? (
            <StampBanner warn icon={<TriangleAlert size={16} strokeWidth={1.8} aria-hidden="true" />}>
              {t((d) => d.fileWrites.run.stoppedFailures)}
            </StampBanner>
          ) : (
            <StampBanner icon={<Info size={16} strokeWidth={1.8} aria-hidden="true" />}>
              {t((d) => d.fileWrites.run.stoppedInfo, { n: view.notStarted.length })}
            </StampBanner>
          )}
          {view.notStarted.length > 0 ? (
            <>
              <StampLabel>{t((d) => d.fileWrites.run.notStarted, { n: view.notStarted.length })}</StampLabel>
              <StampFileList tracks={view.notStarted} flat />
            </>
          ) : null}
        </>
      ) : null}

      {restPending ? (
        <StampBanner icon={<Info size={16} strokeWidth={1.8} aria-hidden="true" />}>
          {t((d) => d.fileWrites.stamp.restPending)}
        </StampBanner>
      ) : null}

      {view.genresKept > 0 ? (
        <StampBanner icon={<Info size={16} strokeWidth={1.8} aria-hidden="true" />}>
          {t((d) => d.fileWrites.stamp.genresKeptN, { n: view.genresKept })}
        </StampBanner>
      ) : null}

      {view.failed.length > 0 ? (
        <>
          <StampLabel>{t((d) => d.fileWrites.run.failedGroup, { n: view.failed.length })}</StampLabel>
          <StampReasonGroup
            reason="failed"
            tracks={view.failed}
            defaultOpen
            hint={t((d) => d.fileWrites.run.failedHint)}
            onRetry={retry}
            retryLabel={t((d) => d.fileWrites.retry)}
          />
        </>
      ) : null}

      {view.skipped.length > 0 && !stopped ? (
        <>
          <StampLabel>{t((d) => d.fileWrites.run.skippedGroup, { n: view.skippedCount })}</StampLabel>
          {lines.map((line) => (
            <StampReasonGroup
              key={line.key}
              reason={line.outcome}
              format={line.format ?? undefined}
              tracks={line.tracks}
              defaultOpen={line.format == null && line.outcome !== "layout"}
              listFiles={line.outcome !== "unchanged"}
              onRetry={retry}
              retryLabel={t((d) => d.fileWrites.run.retryN, { n: line.tracks.length })}
            />
          ))}
        </>
      ) : null}

      {view.written.length > 0 ? (
        <>
          <StampLabel>{t((d) => d.fileWrites.run.writtenGroup, { n: view.written.length })}</StampLabel>
          <StampFileList tracks={view.written} flat />
        </>
      ) : null}
    </>
  );
}
