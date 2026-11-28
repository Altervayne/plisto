// -- Icon Imports --
import { Search, X } from "lucide-react";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./LyricsSearch.module.css";

/**
 * The workspace's search pill: the soft recess of the app's search field with a leading glyph and a clear
 * button once something is typed. The matching itself lives in the list model; this only edits the text.
 */
export function LyricsSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <label className={styles.field}>
      <Search size={15} strokeWidth={1.8} className={styles.glyph} aria-hidden="true" />
      <input
        type="text"
        className={styles.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t((d) => d.lyricsWorkspace.searchPlaceholder)}
        aria-label={t((d) => d.lyricsWorkspace.searchLabel)}
        spellCheck={false}
        autoComplete="off"
      />
      {value ? (
        <button
          type="button"
          className={styles.clear}
          aria-label={t((d) => d.lyricsWorkspace.clearSearch)}
          onClick={() => onChange("")}
        >
          <X size={13} strokeWidth={1.8} aria-hidden="true" />
        </button>
      ) : null}
    </label>
  );
}
