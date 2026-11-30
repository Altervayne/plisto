// -- Framework Imports --
import { useState } from "react";

// -- Component Imports --
import { QuietButton } from "../common/QuietButton";

// -- Icon Imports --
import { ChevronRight } from "lucide-react";

// -- Utils Imports --
import { refusalText } from "./refusalText";

// -- Style Imports --
import styles from "./DuplicatesSheet.module.css";

/** One dismissed set as its row reads: names, a formatted count, and the key Restore hands back. */
export interface DismissedRow {
  key: string;
  title: string;
  artist: string;
  count: string;
}

/**
 * The sets a review no longer offers, collapsed under a disclosure, each with Restore. The caller words
 * the disclosure and the Restore button, so the duplicates and the same-named albums sheets share it.
 */
export function DismissedSection({
  rows,
  label,
  restoreLabel,
  onRestore,
}: {
  rows: DismissedRow[];
  label: string;
  restoreLabel: string;
  onRestore: (key: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (rows.length === 0) return null;

  const restore = async (key: string) => {
    setBusy(key);
    setError(null);
    try {
      await onRestore(key);
    } catch (e) {
      setError(refusalText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={styles.dismissed}>
      <button
        type="button"
        className={styles.disclosure}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRight
          size={15}
          strokeWidth={1.8}
          className={open ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
          aria-hidden="true"
        />
        {label}
      </button>

      {open ? (
        <>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <ul className={styles.dismissedList}>
            {rows.map((row) => (
              <li key={row.key} className={styles.dismissedRow}>
                <span className={styles.dismissedName}>
                  {row.title}
                  <span className={styles.dismissedArtist}> - {row.artist}</span>
                </span>
                <span className={styles.dismissedCount}>{row.count}</span>
                <QuietButton onClick={() => void restore(row.key)} disabled={busy != null}>
                  {restoreLabel}
                </QuietButton>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
