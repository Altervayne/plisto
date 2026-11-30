// -- Framework Imports --
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

// -- Component Imports --
import { PrimaryButton } from "../common/PrimaryButton";
import { QuietButton } from "../common/QuietButton";
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { Tooltip } from "../common/Tooltip";
import { ProjectionPending } from "../organize/ProjectionPending";
import { TwinList } from "./TwinList";

// -- Icon Imports --
import { Merge, TriangleAlert } from "lucide-react";

// -- Hook Imports --
import { useMountTransition } from "../../hooks/useMountTransition";
import { useAlbumTwinsReview } from "./useAlbumTwinsReview";
import { useMergeGate } from "./useMergeGate";

// -- Utils Imports --
import { showMergeAll, summaryText, tickedRequests } from "./reviewModel";

// -- Type Imports --
import type { AlbumTwinsReview } from "./useAlbumTwinsReview";
import type { AlbumTwinsView } from "../../state/shell/store";
import type { WriteGate } from "../organize/useWriteGate";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./AlbumTwinsSheet.module.css";

/** The card's exit before it unmounts, matching --dur-soft on the exit keyframe. */
const EXIT_MS = 200;

/**
 * The sheet's panel contents: the header with its summary, safety line, Merge all and Close, a refusal
 * banner that stays through the reload it caused, then the list or the state standing in for it. Loading
 * and a failed read never show the empty line.
 */
export function SheetPanel({
  review,
  gate,
  onClose,
}: {
  review: AlbumTwinsReview;
  gate: WriteGate;
  onClose: () => void;
}) {
  const t = useT();
  const ready = review.status === "ready";
  const title = review.manual ? t((d) => d.albumTwins.mergeTitle) : t((d) => d.albumTwins.title);
  const open = review.items.filter((i) => i.kind === "open").length;
  const counts = {
    twins: review.groups.filter((g) => g.tier === "twin").length,
    possible: review.groups.filter((g) => g.tier === "possible").length,
    merged: review.items.length - open,
  };
  const picked = review.manual ? (review.groups[0]?.albumIds.length ?? 0) : null;
  const summary = ready && picked !== 0 ? summaryText(counts, picked, t) : "";
  const ticked = tickedRequests(review.groups, review.ticks, review.keepers).length;
  const mergeAll = (
    <PrimaryButton
      onClick={() => void review.mergeAll()}
      disabled={ticked === 0 || gate.blocked || review.busy != null}
    >
      <Merge size={15} strokeWidth={1.8} aria-hidden="true" />
      {t((d) => d.albumTwins.mergeAll, { n: ticked })}
    </PrimaryButton>
  );

  return (
    <>
      <div className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title}>{title}</h2>
          {summary !== "" ? (
            <p className={styles.summary}>{summary}</p>
          ) : null}
          <p className={styles.safety}>{t((d) => d.albumTwins.safety)}</p>
        </div>
        <div className={styles.headerActions}>
          {ready && !review.manual && showMergeAll(review.groups, review.ticks) ? (
            gate.tip ? (
              <Tooltip label={gate.tip}>
                <span className={styles.tipWrap} tabIndex={0}>
                  {mergeAll}
                </span>
              </Tooltip>
            ) : (
              mergeAll
            )
          ) : null}
          <QuietButton onClick={onClose}>{t((d) => d.common.close)}</QuietButton>
        </div>
      </div>

      {review.banner != null ? (
        <div className={styles.refusal} role="alert">
          <TriangleAlert size={15} strokeWidth={1.8} aria-hidden="true" />
          <p>
            <b>{t((d) => d.albumTwins.nothingChanged)}</b> {review.banner}
          </p>
        </div>
      ) : null}

      {ready ? (
        <ScrollArea className={styles.list}>
          <TwinList review={review} gate={gate} />
        </ScrollArea>
      ) : (
        <div className={styles.pending}>
          {review.status === "loading" ? (
            <ProjectionPending
              state="loading"
              title={t((d) => d.albumTwins.loadingTitle)}
              line={t((d) => d.albumTwins.loadingLine)}
            />
          ) : (
            <ProjectionPending
              state="stalled"
              title={t((d) => d.albumTwins.failedTitle)}
              line={t((d) => d.albumTwins.failedLine)}
              onRetry={review.retry}
            />
          )}
        </div>
      )}
    </>
  );
}

/**
 * The same-named albums sheet, a dimmed modal over the library: the detected groups to review, or one
 * group of albums picked by hand. Portals to the body and closes on Escape, the backdrop, or Close.
 */
export function AlbumTwinsSheet({ view, onClose }: { view: NonNullable<AlbumTwinsView>; onClose: () => void }) {
  const t = useT();
  const review = useAlbumTwinsReview(view);
  const gate = useMergeGate();

  // Own the card's lifetime so a close plays its exit before the host drops it.
  const [open, setOpen] = useState(true);
  const card = useMountTransition(open, EXIT_MS);
  const requestClose = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!card.mounted) onClose();
  }, [card.mounted, onClose]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  if (!card.mounted) return null;

  const label = view.kind === "manual" ? t((d) => d.albumTwins.mergeTitle) : t((d) => d.albumTwins.title);
  return createPortal(
    <div className={styles.overlay} data-state={card.state}>
      <div className={styles.backdrop} onClick={requestClose} aria-hidden="true" />
      <div
        className={view.kind === "manual" ? `${styles.panel} ${styles.short}` : styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <SheetPanel review={review} gate={gate} onClose={requestClose} />
      </div>
    </div>,
    document.body,
  );
}
