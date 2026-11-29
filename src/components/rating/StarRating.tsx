// -- Framework Imports --
import { useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent } from "react";

// -- Icon Imports --
import { Star } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../common/Tooltip/Tooltip";

// -- Utils Imports --
import { starClick } from "../../lib/ratings/starClick";
import { starKeyTarget, tabStar } from "../../lib/ratings/starKeys";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./StarRating.module.css";

const SLOTS = [1, 2, 3, 4, 5];

/**
 * Five stars as one radio group and one tab stop: the arrows, Home and End move between the stars, and
 * Enter, Space or a click rates. Hovering previews the fill up to the pointer; clicking the current star
 * keeps it. A file rating draws in the quieter ink with "From the file" on hover. Disabled, the stars stay
 * readable but inert, with the reason on hover. Presentational: the caller writes.
 */
export function StarRating({
  stars,
  fromFile = false,
  size = 13,
  large = false,
  disabledReason,
  onRate,
}: {
  stars: number;
  fromFile?: boolean;
  size?: number;
  /** The roomier hit area of a field, as in the detail peek. */
  large?: boolean;
  disabledReason?: string;
  onRate: (stars: number) => void;
}) {
  const t = useT();
  // The star holding the tab stop while focus is inside the group; outside it, the current rating's.
  const [focused, setFocused] = useState<number | null>(null);
  const disabled = disabledReason != null;
  const file = fromFile && stars > 0;
  const stop = focused ?? tabStar(stars);

  const click = (n: number) => (e: MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    const next = starClick({ stars, fromFile }, n);
    if (next != null) onRate(next);
  };

  // Moves stay inside the group, and Enter and Space act on the star alone; a host row would otherwise
  // open its peek or move its own focus.
  const onKeyDown = (n: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.stopPropagation();
      return;
    }
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const target = starKeyTarget(e.key, n, rtl);
    if (target == null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = e.currentTarget.parentElement?.children[target - 1];
    if (next instanceof HTMLElement) next.focus();
  };

  const onBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(null);
  };

  const group = (
    <span
      role="radiogroup"
      className={large ? `${styles.group} ${styles.large}` : styles.group}
      data-file={file ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      aria-label={stars > 0 ? t((d) => d.ratings.rated, { n: stars }) : t((d) => d.ratings.notRated)}
      aria-disabled={disabled || undefined}
      onBlur={onBlur}
    >
      {SLOTS.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={n === stars}
          tabIndex={n === stop ? 0 : -1}
          className={n <= stars ? `${styles.star} ${styles.on}` : styles.star}
          aria-label={t((d) => d.ratings.rateStars, { n })}
          aria-disabled={disabled || undefined}
          onClick={click(n)}
          onFocus={() => setFocused(n)}
          onKeyDown={onKeyDown(n)}
        >
          <Star size={size} strokeWidth={2} />
        </button>
      ))}
    </span>
  );

  const tip = disabledReason ?? (file ? t((d) => d.ratings.fromFile) : null);
  return tip ? <Tooltip label={tip}>{group}</Tooltip> : group;
}
