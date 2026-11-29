// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { X } from "lucide-react";

// -- Component Imports --
import { StarRating } from "./StarRating";

// -- Hook Imports --
import { useMountTransition } from "../../hooks/useMountTransition";

// -- Utils Imports --
import { distinctStars, mixedStars } from "../../lib/ratings/targets";
import { resolveRating } from "../../lib/ratings/resolveRating";

// -- Type Imports --
import type { TrackRow } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SelectionRatePopover.module.css";

/** The popover's exit before it unmounts, matching --dur-fast on the exit keyframe. */
const EXIT_MS = 120;

/**
 * The selection bar's Rate popover: five stars and Clear rating over the bar. A selection that shares one
 * rating shows it; a mixed one shows empty stars and names the values it holds. Rating or clearing writes
 * through `onRate` and closes it; a transparent backdrop catches an outside click, and so does Escape. Tab
 * stays inside while it is open, and closing returns focus to the button that opened it. Clear rating is
 * inert when no selected track shows a rating.
 */
export function SelectionRatePopover({
  tracks,
  onRate,
  onClose,
}: {
  tracks: TrackRow[];
  onRate: (stars: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const stage = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const opener = useRef<Element | null>(null);

  // A dismiss plays the exit before the parent drops the popover.
  const [open, setOpen] = useState(true);
  const popover = useMountTransition(open, EXIT_MS);
  const requestClose = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (popover.mounted) return;
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true });
    onClose();
  }, [popover.mounted, onClose]);

  useEffect(() => {
    opener.current = document.activeElement;
    stage.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
  }, []);

  if (!popover.mounted) return null;

  const shared = mixedStars(tracks);
  const mixed = shared === "mixed";
  const stars = typeof shared === "number" ? shared : 0;
  const fromFile = tracks.length > 0 && tracks.every((track) => resolveRating(track).fromFile);

  const caption = mixed
    ? t((d) => d.ratings.mixed, {
        list: distinctStars(tracks)
          .map((n) => (n === 0 ? t((d) => d.ratings.notRatedItem) : t((d) => d.ratings.starsCount, { n })))
          .join(", "),
      })
    : t((d) => d.ratings.rateTracks, { n: tracks.length });

  const anyRated = tracks.some((track) => resolveRating(track).stars > 0);

  // Wraps Tab between the popover's own stops.
  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    const stops = [...(panelRef.current?.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])') ?? [])];
    if (stops.length === 0) return;
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at === stops.length - 1 ? 0 : at + 1;
    e.preventDefault();
    stops[next].focus();
  };

  const rate = (n: number) => {
    onRate(n);
    requestClose();
  };

  return (
    <>
      <div className={styles.backdrop} onClick={requestClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className={styles.panel}
        data-state={popover.state}
        role="dialog"
        aria-label={t((d) => d.ratings.rateSelection)}
        onKeyDown={(e) => {
          if (e.key === "Tab") return trapTab(e);
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          requestClose();
        }}
      >
        <div className={styles.line}>
          <div ref={stage}>
            <StarRating stars={stars} fromFile={fromFile} size={20} large onRate={rate} />
          </div>
          <span className={styles.caption}>{caption}</span>
        </div>
        <div className={styles.gap} role="separator" />
        <button type="button" className={styles.clear} aria-disabled={!anyRated || undefined} onClick={() => (anyRated ? rate(0) : requestClose())}>
          <X size={14} strokeWidth={1.8} aria-hidden="true" />
          <span className={styles.label}>{t((d) => d.ratings.clearRating)}</span>
          <span className={styles.hint} aria-hidden="true">
            0
          </span>
        </button>
      </div>
    </>
  );
}
