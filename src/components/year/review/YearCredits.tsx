// -- Type Imports --
import type { Credits } from "./creditsText";

// -- Style Imports --
import styles from "./YearReviewPage.module.css";

/** The credits under the sleeve: the plays figure, the lines behind it and the small print. */
export function YearCredits({ credits }: { credits: Credits }) {
  return (
    <div className={styles.credits}>
      <span className={styles.big}>{credits.big}</span>
      {credits.lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
      <span className={styles.fine}>{credits.fine}</span>
    </div>
  );
}
