// -- Component Imports --
import { StarRating } from "./StarRating";

// -- State Imports --
import { rateOne } from "../../state/ratings/actions";
import { useTrackRating } from "../../state/ratings/useTrackRating";

// -- Style Imports --
import styles from "./RatingCell.module.css";

/**
 * A row's stars. A rated track shows them at rest; an unrated one hides them until its `data-rating-host`
 * row is hovered or holds focus. `holdWidth` keeps the hidden stars in the flow, for a row whose stars sit
 * in an auto column; without it they leave the flow, which suits a fixed-width column.
 */
export function RatingCell({
  trackId,
  holdWidth = false,
  disabledReason,
}: {
  trackId: number;
  holdWidth?: boolean;
  disabledReason?: string;
}) {
  const { stars, fromFile } = useTrackRating(trackId);
  const rest = stars > 0 ? "" : holdWidth ? styles.held : styles.collapsed;

  return (
    <span className={rest ? `${styles.cell} ${rest}` : styles.cell} data-unrated={stars > 0 ? undefined : ""}>
      <span className={styles.stars}>
        <StarRating
          stars={stars}
          fromFile={fromFile}
          disabledReason={disabledReason}
          onRate={(n) => void rateOne(trackId, n)}
        />
      </span>
    </span>
  );
}
