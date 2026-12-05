// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";

// -- Hook Imports --
import { useBrowseListenCard } from "./useBrowseListenCard";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./BrowseListenCard.module.css";

/**
 * The one-time question over the shelf: float above it without moving it, take no focus, and give way to
 * a short confirmation after Turn on. Renders nothing once answered or while the Player is busy. An answer
 * that lands while focus is inside the card hands focus to `onAnswered` before the buttons unmount.
 */
export function BrowseListenCard({ reduced, onAnswered }: { reduced: boolean; onAnswered: () => void }) {
  const t = useT();
  const { phase, turnOn, decline } = useBrowseListenCard(reduced);
  const cardRef = useRef<HTMLDivElement | null>(null);
  if (phase == null) return null;
  const asking = phase === "ask";

  const answer = (choose: () => void) => () => {
    if (cardRef.current?.contains(document.activeElement)) onAnswered();
    choose();
  };

  return (
    <div
      ref={cardRef}
      className={styles.card}
      role={asking ? "group" : undefined}
      aria-labelledby={asking ? "browse-listen-title" : undefined}
      data-out={phase === "fading" ? "" : undefined}
      data-reduced={reduced ? "" : undefined}
    >
      {asking ? (
        <>
          <h3 className={styles.title} id="browse-listen-title">
            {t((d) => d.collection.browseListenTitle)}
          </h3>
          <p className={styles.body}>{t((d) => d.collection.browseListenBody)}</p>
          <div className={styles.actions}>
            <PrimaryButton onClick={answer(turnOn)}>{t((d) => d.collection.browseListenOn)}</PrimaryButton>
            <QuietButton onClick={answer(decline)}>{t((d) => d.collection.browseListenNo)}</QuietButton>
          </div>
          <p className={styles.note}>{t((d) => d.collection.browseListenNote)}</p>
        </>
      ) : (
        <p className={styles.thanks}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          <span aria-hidden="true">{t((d) => d.collection.browseListenThanks)}</span>
        </p>
      )}
      {/* Mounted while asking and filled on confirmation, so the text arrives as a change and is announced. */}
      <div className={styles.live} aria-live="polite" role="status">
        {phase === "thanks" ? t((d) => d.collection.browseListenThanks) : ""}
      </div>
    </div>
  );
}
