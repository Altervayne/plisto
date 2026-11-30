// -- Component Imports --
import { QuietButton } from "../common/QuietButton";

// -- Icon Imports --
import { Undo2 } from "lucide-react";

// -- State Imports --
import { useIsLatestAlbumMerge } from "../../state/organize/store";

// -- Type Imports --
import type { Landed } from "./reviewModel";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./TwinGroupCard.module.css";

/**
 * A group just merged, collapsed to its receipt line. Undo shows while this merge is still the latest
 * undo step; a group merged by Merge all leaves its undo to the banner's Undo all. `onUndo` runs the
 * undo and drops the line only once it landed.
 */
export function MergedTwinCard({ landed, onUndo }: { landed: Landed; onUndo: () => void }) {
  const t = useT();
  const latest = useIsLatestAlbumMerge([landed.receipt]);
  const artist = landed.group.artist;
  const playlists =
    landed.playlists > 0 ? t((d) => d.albumTwins.receiptPlaylists, { n: landed.playlists }) : "";
  const line = t((d) => d.albumTwins.receipt, {
    n: landed.receipt.moved_members.length,
    title: landed.keeperTitle,
    playlists,
  });

  return (
    <section className={`${styles.card} ${styles.merged}`} aria-label={landed.keeperTitle}>
      <div className={styles.head}>
        <div className={styles.names}>
          <span className={styles.title}>{landed.keeperTitle}</span>
          <span className={artist ? styles.artist : `${styles.artist} ${styles.noArtist}`}>
            {artist ?? t((d) => d.albumTwins.noArtist)}
          </span>
        </div>
      </div>
      <div className={styles.receipt}>
        <p className={styles.receiptLine} role="status">
          {line}
        </p>
        {latest && !landed.batch ? (
          <QuietButton onClick={onUndo}>
            <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />
            {t((d) => d.common.undo)}
          </QuietButton>
        ) : null}
      </div>
    </section>
  );
}
