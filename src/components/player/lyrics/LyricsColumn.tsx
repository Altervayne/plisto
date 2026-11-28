// -- Component Imports --
import { QueueColumnHeader } from "../QueueColumnHeader";
import { LyricsEmpty } from "./LyricsEmpty";
import { LyricsFoot } from "./LyricsFoot";
import { LyricsLines } from "./LyricsLines";
import { LyricsPlain } from "./LyricsPlain";

// -- State Imports --
import { useLyrics } from "../../../state/player/useLyrics";

// -- Style Imports --
import styles from "./LyricsColumn.module.css";

/**
 * The Player's right column on Lyrics: the playing track's lyrics on the queue's frosted plate, under the
 * same switch. Synced lyrics follow playback, plain lyrics read as static text, and a track with none says
 * where Plisto looks. The foot names the source. While the lyrics load the plate stays empty rather than
 * flashing the empty state. The lines remount per track, so a new track starts following from its top.
 */
export function LyricsColumn({ trackId }: { trackId: number }) {
  const lyrics = useLyrics(trackId);

  let body = <div className={styles.fill} />;
  if (lyrics.shape === "none") body = <LyricsEmpty />;
  else if (lyrics.shape === "plain" && lyrics.doc) body = <LyricsPlain doc={lyrics.doc} />;
  else if (lyrics.shape === "synced" && lyrics.doc) body = <LyricsLines key={trackId} doc={lyrics.doc} />;

  return (
    <div className={styles.column}>
      <QueueColumnHeader />
      {body}
      {lyrics.view?.source ? <LyricsFoot source={lyrics.view.source} others={lyrics.view.others} /> : null}
    </div>
  );
}
