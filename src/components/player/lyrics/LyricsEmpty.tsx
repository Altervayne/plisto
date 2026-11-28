// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsEmpty.module.css";

/** The column for a track with no lyrics: what is missing, and where Plisto looks for lyrics. */
export function LyricsEmpty() {
  const t = useT();
  return (
    <div className={styles.empty}>
      <p className={styles.title}>{t((d) => d.player.lyrics.noneTitle)}</p>
      <p className={styles.line}>{t((d) => d.player.lyrics.noneLine)}</p>
    </div>
  );
}
