// -- Icon Imports --
import { Pencil } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";

// -- State Imports --
import { openLyrics } from "../../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsEmpty.module.css";

/**
 * The column for a track with no lyrics: what is missing, where Plisto looks, and the door to write them
 * in the Lyrics workspace. A file opened from outside the library (negative id) has no door; it says why.
 */
export function LyricsEmpty({ trackId }: { trackId: number }) {
  const t = useT();
  return (
    <div className={styles.empty}>
      <p className={styles.title}>{t((d) => d.player.lyrics.noneTitle)}</p>
      <p className={styles.line}>{t((d) => d.player.lyrics.noneLine)}</p>
      {trackId > 0 ? (
        <QuietButton onClick={() => openLyrics(trackId)}>
          <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.lyricsWorkspace.addLyrics)}
        </QuietButton>
      ) : (
        <p className={styles.line}>{t((d) => d.lyricsWorkspace.openedReadOnly)}</p>
      )}
    </div>
  );
}
