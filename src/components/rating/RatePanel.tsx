// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- Icon Imports --
import { X } from "lucide-react";

// -- Component Imports --
import { StarRating } from "./StarRating";

// -- State Imports --
import { rateOne } from "../../state/ratings/actions";
import { useTrackRating } from "../../state/ratings/useTrackRating";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./RatePanel.module.css";

/**
 * The row menu's Rate panel: five stars, a caption naming the current rating and where it comes from, and
 * Clear rating. Rating closes the menu. Focus lands on the star holding the tab stop.
 */
export function RatePanel({ trackId, close }: { trackId: number; close: () => void }) {
  const t = useT();
  const { stars, fromFile } = useTrackRating(trackId);
  const stage = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    stage.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
  }, []);

  const rate = (n: number) => {
    void rateOne(trackId, n);
    close();
  };

  const count = t((d) => d.ratings.starsCount, { n: stars });
  const caption =
    stars === 0
      ? t((d) => d.ratings.notRated)
      : fromFile
        ? t((d) => d.ratings.fromFileCaption, { stars: count })
        : count;

  return (
    <div className={styles.panel}>
      <div ref={stage} className={styles.stars}>
        <StarRating stars={stars} fromFile={fromFile} size={22} large onRate={rate} />
      </div>
      <div className={styles.caption}>{caption}</div>
      <div className={styles.gap} role="separator" />
      <button type="button" className={styles.clear} aria-disabled={stars === 0 || undefined} onClick={() => stars > 0 && rate(0)}>
        <X size={16} strokeWidth={1.8} aria-hidden="true" />
        <span className={styles.label}>{t((d) => d.ratings.clearRating)}</span>
        <span className={styles.hint} aria-hidden="true">
          0
        </span>
      </button>
    </div>
  );
}
