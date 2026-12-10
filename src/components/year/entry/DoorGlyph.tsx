// -- Component Imports --
import { YearSleeve } from "../YearSleeve";

// -- State Imports --
import { useMonthPalettes } from "../../../state/year/useMonthPalettes";
import { useYearReview } from "../../../state/year/useYearReview";

// -- Style Imports --
import styles from "./YearDoor.module.css";

/** A year's sleeve at glyph size, for the door and the years menu. Sealed until its review arrives. */
export function DoorGlyph({ year }: { year: number }) {
  const { review } = useYearReview(year);
  const months = (review?.months ?? []).map((m) => ({ plays: m.plays, albumId: m.album_id }));
  const palettes = useMonthPalettes(months.map((m) => m.albumId));
  return (
    <span className={styles.glyph}>
      <YearSleeve months={months} year={year} size={20} palettes={palettes} sealed={!review || review.plays === 0} />
    </span>
  );
}
