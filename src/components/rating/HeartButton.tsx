// -- Framework Imports --
import type { KeyboardEvent, MouseEvent } from "react";

// -- Icon Imports --
import { Heart } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../common/Tooltip/Tooltip";

// -- State Imports --
import { heartOne } from "../../state/ratings/actions";
import { useTrackRating } from "../../state/ratings/useTrackRating";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./HeartButton.module.css";

// Enter and Space on the heart act on the heart alone; a host row would otherwise open its peek.
function keepActivation(e: KeyboardEvent) {
  if (e.key === "Enter" || e.key === " ") e.stopPropagation();
}

/**
 * One track's favourite toggle. Set, it fills with --heart; unset, it is an --ink-3 outline. `reveal`
 * hides an unset heart until its `data-rating-host` row is hovered or holds focus; it keeps its lane.
 * Disabled, it stays inert with the reason on hover. A surface with no app store rows (the pop-out
 * widget) passes `control`, which replaces the store's state and write.
 */
export function HeartButton({
  trackId,
  size = 15,
  large = false,
  reveal = false,
  disabledReason,
  className,
  control,
  withWords = false,
}: {
  trackId: number;
  size?: number;
  /** The roomier, veiled hit area of a header, as beside the peek's title. */
  large?: boolean;
  reveal?: boolean;
  disabledReason?: string;
  className?: string;
  control?: { favourite: boolean; onToggle: (on: boolean) => void; inert?: boolean };
  /** Beside a title a visualizer keeps clear of: the heart counts in the title's hush rect. */
  withWords?: boolean;
}) {
  const t = useT();
  const stored = useTrackRating(trackId).favourite;
  const favourite = control ? control.favourite : stored;
  const disabled = disabledReason != null || control?.inert === true;
  const label = favourite ? t((d) => d.ratings.removeFavourite) : t((d) => d.ratings.favourite);

  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (control) control.onToggle(!favourite);
    else void heartOne(trackId, !favourite);
  };

  const classes = [styles.heart, large ? styles.large : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <Tooltip label={disabledReason ?? label}>
      <button
        type="button"
        className={classes}
        data-on={favourite ? "" : undefined}
        data-reveal={reveal && !favourite ? "" : undefined}
        data-hush-with-words={withWords ? "" : undefined}
        aria-label={label}
        aria-disabled={disabled || undefined}
        onClick={toggle}
        onKeyDown={keepActivation}
      >
        <Heart size={size} strokeWidth={2} />
      </button>
    </Tooltip>
  );
}
