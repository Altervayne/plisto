// -- Component Imports --
import { QuietButton } from "../common/QuietButton";

// -- Icon Imports --
import { Check, Undo2 } from "lucide-react";

// -- State Imports --
import { useIsLatestAlbumMerge } from "../../state/organize/store";

// -- Type Imports --
import type { MergeBatch } from "./useAlbumTwinsReview";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./MergeAllBanner.module.css";

/**
 * What one Merge all did, above its receipts: sets merged, tracks moved, playlists changed. Its one Undo
 * all reverts every group of the batch together, shown while the batch is the latest undo step.
 */
export function MergeAllBanner({ batch, onUndoAll }: { batch: MergeBatch; onUndoAll: () => void }) {
  const t = useT();
  const latest = useIsLatestAlbumMerge(batch.receipts);
  const text = t((d) => d.albumTwins.banner, {
    sets: t((d) => d.albumTwins.bannerSets, { n: batch.receipts.length }),
    tracks: t((d) => d.albumTwins.bannerTracks, { n: batch.tracks }),
    playlists: batch.playlists > 0 ? t((d) => d.albumTwins.bannerPlaylists, { n: batch.playlists }) : "",
  });

  return (
    <div className={styles.banner} role="status">
      <Check size={16} strokeWidth={2.4} aria-hidden="true" />
      <p className={styles.text}>{text}</p>
      {latest ? (
        <QuietButton onClick={onUndoAll}>
          <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.albumTwins.undoAll)}
        </QuietButton>
      ) : null}
    </div>
  );
}
