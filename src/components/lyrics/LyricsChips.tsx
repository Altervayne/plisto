// -- Unit Imports --
import { LYRICS_FILTERS } from "../../state/lyrics/listModel";
import type { LyricsFilter } from "../../state/lyrics/listModel";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Style Imports --
import styles from "./LyricsChips.module.css";

/**
 * The lyrics-kind chips, toggle buttons with the count the current search would show. Before the index has
 * read every track they are off and carry no count, since a count would be a guess.
 */
export function LyricsChips({
  filter,
  counts,
  disabled,
  onToggle,
}: {
  filter: LyricsFilter | null;
  counts: Record<LyricsFilter, number>;
  disabled: boolean;
  onToggle: (filter: LyricsFilter) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const labels: Record<LyricsFilter, string> = {
    none: t((d) => d.lyricsWorkspace.kindNone),
    plain: t((d) => d.lyricsWorkspace.kindPlain),
    synced: t((d) => d.lyricsWorkspace.kindSynced),
  };
  return (
    <div className={styles.chips} role="group" aria-label={t((d) => d.lyricsWorkspace.filterLabel)}>
      {LYRICS_FILTERS.map((kind) => (
        <button
          key={kind}
          type="button"
          className={`${styles.chip} ${filter === kind && !disabled ? styles.on : ""}`}
          aria-pressed={filter === kind && !disabled}
          disabled={disabled}
          onClick={() => onToggle(kind)}
        >
          {labels[kind]}
          {disabled ? null : <span className={styles.count}>{counts[kind].toLocaleString(locale)}</span>}
        </button>
      ))}
    </div>
  );
}
