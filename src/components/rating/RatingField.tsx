// -- Component Imports --
import { StarRating } from "./StarRating";

// -- State Imports --
import { rateOne } from "../../state/ratings/actions";
import { useTrackRating } from "../../state/ratings/useTrackRating";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./RatingField.module.css";

/**
 * The detail peek's Rating field: a micro-label over five stars that always show, even empty, with a note
 * beside them saying where the value comes from.
 */
export function RatingField({
  trackId,
  labelClassName,
  disabledReason,
}: {
  trackId: number;
  /** The peek's own micro-label face, so the field reads like its neighbours. */
  labelClassName?: string;
  disabledReason?: string;
}) {
  const t = useT();
  const { stars, fromFile } = useTrackRating(trackId);
  const note =
    stars === 0
      ? t((d) => d.ratings.notRated)
      : fromFile
        ? t((d) => d.ratings.fromFile)
        : t((d) => d.ratings.outOfFive, { n: stars });

  return (
    <div className={styles.field}>
      <span className={labelClassName}>{t((d) => d.ratings.field)}</span>
      <div className={styles.line}>
        <StarRating
          stars={stars}
          fromFile={fromFile}
          size={17}
          large
          disabledReason={disabledReason}
          onRate={(n) => void rateOne(trackId, n)}
        />
        <span className={styles.note}>{note}</span>
      </div>
    </div>
  );
}
