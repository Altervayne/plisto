// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";

// -- Icon Imports --
import { Star } from "lucide-react";

// -- Hook Imports --
import { useImageUrl } from "./useImageUrl";

// -- Type Imports --
import type { PickerImages } from "./pickerImages";

// -- Style Imports --
import styles from "./PickerPreview.module.css";

/** Render edges for the three sizes the item wears: header, tile and row, each drawn at twice its size. */
const BIG = 440;
const MID = 96;
const ROW = 56;

/**
 * The item wearing the focused cover at header, tile and row size, with the cover's name, its style and
 * the favourite star. Each size is its own render, so the small-size drawing rules apply.
 */
export function PickerPreview({
  images,
  coverId,
  coverName,
  styleName,
  title,
  meta,
  favourite,
  labels,
  onToggleFavourite,
  onUse,
  onCancel,
}: {
  images: PickerImages;
  coverId: string | null;
  coverName: string;
  styleName: string;
  title: string;
  meta: string;
  favourite: boolean;
  labels: { favourite: string; use: string; cancel: string };
  onToggleFavourite: () => void;
  /** Absent while nothing can be applied: the button is held. */
  onUse?: () => void;
  onCancel: () => void;
}) {
  const big = useImageUrl(images, coverId, BIG);
  const mid = useImageUrl(images, coverId, MID);
  const row = useImageUrl(images, coverId, ROW);
  const frame = (url: string | undefined, className: string) => (
    <span className={`${styles.frame} ${className}`}>{url ? <img src={url} alt="" draggable={false} /> : null}</span>
  );

  return (
    <div className={styles.preview}>
      <div className={styles.big}>{frame(big, styles.bigFrame)}</div>
      <div className={styles.item}>
        <div className={styles.title}>{title}</div>
        <div className={styles.meta}>{meta}</div>
      </div>
      <div className={styles.chosen}>
        <span className={styles.name}>{coverName}</span>
        <span className={styles.style}>{styleName}</span>
        {coverId ? (
          <Tooltip label={labels.favourite}>
            <button
              type="button"
              tabIndex={-1}
              className={favourite ? `${styles.star} ${styles.starOn}` : styles.star}
              aria-label={labels.favourite}
              aria-pressed={favourite}
              onClick={onToggleFavourite}
            >
              <Star size={15} strokeWidth={1.8} fill={favourite ? "currentColor" : "none"} aria-hidden="true" />
            </button>
          </Tooltip>
        ) : null}
      </div>
      <div className={styles.small}>
        {frame(mid, styles.midFrame)}
        <span className={styles.rowLine}>
          {frame(row, styles.rowFrame)}
          <span className={styles.rowText}>
            <b>{title}</b>
            <span>{meta}</span>
          </span>
        </span>
      </div>
      <div className={styles.actions}>
        <span className={styles.spacer} />
        <QuietButton onClick={onCancel}>{labels.cancel}</QuietButton>
        <PrimaryButton onClick={onUse} disabled={!onUse || !coverId}>
          {labels.use}
        </PrimaryButton>
      </div>
    </div>
  );
}
