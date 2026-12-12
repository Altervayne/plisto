// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";

// -- Icon Imports --
import { ChevronRight, ImageIcon, Star } from "lucide-react";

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
/** The warning's side-by-side swatches, drawn at twice their size. */
const SWATCH = 88;

/** An image of the user's own in place of a Plisto cover: its src, its name and where it comes from. */
export interface PreviewOwn {
  src: string | null;
  name: string;
  detail: string;
}

/** The warning shown when a Plisto cover would cover the item's own art. */
export interface PreviewWarning {
  artSrc: string | null;
  labels: { title: string; art: string; cover: string; body: string };
}

/**
 * The item wearing the focused choice at header, tile and row size, with its name, where it comes from
 * and the favourite star. A Plisto cover renders each size on its own, so the small-size drawing rules
 * apply; an image of the user's own shows as it is. `warning` replaces the small sizes with the
 * comparison of the user's art and the Plisto cover over it.
 */
export function PickerPreview({
  images,
  coverId,
  coverName,
  styleName,
  own,
  title,
  meta,
  favourite,
  note,
  warning,
  labels,
  secondary,
  busy,
  onToggleFavourite,
  onUse,
  onCancel,
}: {
  images: PickerImages;
  coverId: string | null;
  coverName: string;
  styleName: string;
  own?: PreviewOwn | null;
  title: string;
  meta: string;
  favourite: boolean;
  note?: string;
  warning?: PreviewWarning | null;
  labels: { favourite: string; use: string; cancel: string };
  /** A second way out beside Cancel: show the user's art again, or clear the cover. */
  secondary?: { label: string; onClick: () => void } | null;
  busy?: boolean;
  onToggleFavourite: () => void;
  /** Absent while nothing can be applied: the button is held. */
  onUse?: () => void;
  onCancel: () => void;
}) {
  const library = own ? null : coverId;
  const big = useImageUrl(images, library, BIG);
  const mid = useImageUrl(images, library, MID);
  const row = useImageUrl(images, library, ROW);
  const swatch = useImageUrl(images, warning ? library : null, SWATCH);
  const pick = (url: string | undefined) => (own ? (own.src ?? undefined) : url);
  const frame = (url: string | undefined, className: string) => (
    <span className={`${styles.frame} ${className}`}>{url ? <img src={url} alt="" draggable={false} /> : null}</span>
  );

  return (
    <div className={styles.preview}>
      <div className={styles.big}>{frame(pick(big), warning ? styles.warnFrame : styles.bigFrame)}</div>
      <div className={styles.item}>
        <div className={styles.title}>{title}</div>
        <div className={styles.meta}>{meta}</div>
      </div>
      <div className={styles.chosen}>
        <span className={styles.name}>{own ? own.name : coverName}</span>
        <span className={styles.style}>{own ? own.detail : styleName}</span>
        {coverId && !own ? (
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
      {warning ? (
        <div className={styles.warn} role="note">
          <div className={styles.warnTitle}>
            <ImageIcon size={14} strokeWidth={1.8} aria-hidden="true" />
            <b>{warning.labels.title}</b>
          </div>
          <div className={styles.compare}>
            <span className={styles.side}>
              {frame(warning.artSrc ?? undefined, styles.swatch)}
              {warning.labels.art}
            </span>
            <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className={styles.side}>
              {frame(swatch, styles.swatch)}
              {warning.labels.cover}
            </span>
          </div>
          <p>{warning.labels.body}</p>
        </div>
      ) : (
        <div className={styles.small}>
          {frame(pick(mid), styles.midFrame)}
          <span className={styles.rowLine}>
            {frame(pick(row), styles.rowFrame)}
            <span className={styles.rowText}>
              <b>{title}</b>
              <span>{meta}</span>
            </span>
          </span>
        </div>
      )}
      {note ? <p className={styles.note}>{note}</p> : null}
      <div className={styles.actions}>
        {secondary ? (
          <QuietButton onClick={secondary.onClick} disabled={busy}>
            {secondary.label}
          </QuietButton>
        ) : null}
        <span className={styles.end}>
          <QuietButton onClick={onCancel}>{labels.cancel}</QuietButton>
          <PrimaryButton onClick={onUse} disabled={busy || !onUse || (!coverId && !own)}>
            {labels.use}
          </PrimaryButton>
        </span>
      </div>
    </div>
  );
}
