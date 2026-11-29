// -- Icon Imports --
import { Heart, Star } from "lucide-react";

// -- Style Imports --
import styles from "./FacetFilter.module.css";

const STARS: Record<string, number> = { "5": 5, "4+": 4, "3+": 3 };

/**
 * The static mark beside a Rating facet value in the menu: five star slots for the star values (the
 * counted ones filled, the rest faint outlines), an outline heart for favourites, nothing for unrated.
 * Decorative; the value's text is its name.
 */
export function RatingValueGlyph({ value }: { value: string }) {
  const count = STARS[value];
  if (count) {
    return (
      <span className={styles.ratingGlyph} aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) =>
          i < count ? (
            <Star key={i} size={13} strokeWidth={2} fill="currentColor" />
          ) : (
            <Star key={i} size={13} strokeWidth={2} className={styles.ratingSlot} />
          ),
        )}
      </span>
    );
  }
  if (value === "favourite") {
    return (
      <span className={styles.ratingGlyph} aria-hidden="true">
        <Heart size={14} strokeWidth={2} />
      </span>
    );
  }
  return null;
}
