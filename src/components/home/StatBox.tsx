// -- Utils Imports --
import { formatCount } from "../../lib/format";

// -- Style Imports --
import styles from "./HomeBox.module.css";

/**
 * A stat box: a micro-label over a hero count and a one-line verb, the whole region a click to its
 * destination. At zero the count dims and the verb settles to a good-tone all-clear line; a nonzero
 * backlog wears a warn pip before the label while the number stays full ink. A null count (not known
 * yet) shows the label alone. A calm box never wears the pip: its count is a fact, not a backlog.
 */
export function StatBox({
  label,
  count,
  verb,
  settled,
  calm = false,
  onClick,
}: {
  label: string;
  count: number | null;
  verb: string;
  settled: string;
  calm?: boolean;
  onClick: () => void;
}) {
  const zero = count === 0;

  return (
    <button type="button" className={styles.stat} onClick={onClick}>
      <span className={styles.label}>
        {calm || zero || count == null ? null : <span className={styles.pip} aria-hidden="true" />}
        {label}
      </span>
      {count == null ? null : (
        <>
          <span className={styles.num} data-zero={zero ? "" : undefined}>
            {formatCount(count)}
          </span>
          <span className={styles.verb} data-good={zero ? "" : undefined}>
            {zero ? settled : verb}
          </span>
        </>
      )}
    </button>
  );
}
