// -- Framework Imports --
import { useCallback } from "react";

// -- Component Imports --
import { DismissedSection } from "../duplicates/DismissedSection";
import { MergedTwinCard } from "./MergedTwinCard";
import { MergeAllBanner } from "./MergeAllBanner";
import { TwinGroupCard } from "./TwinGroupCard";

// -- State Imports --
import { usePlaylistsStore } from "../../state/playlists/store";

// -- Hook Imports --
import { useNoteBatcher } from "./useMergePreview";

// -- Utils Imports --
import { isTicked, keeperOf, previewFor, splitSections } from "./reviewModel";

// -- Type Imports --
import type { AlbumTwinsReview } from "./useAlbumTwinsReview";
import type { TwinItem } from "./reviewModel";
import type { WriteGate } from "../organize/useWriteGate";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./AlbumTwinsSheet.module.css";

/**
 * The loaded sheet's list: the Merge all result, the sure twins, then the possible ones, each under its
 * label, then the dismissed groups. Picked by hand, the one group shows alone with no labels. The empty
 * line reads "none" until something was merged or dismissed, then "none left".
 */
export function TwinList({ review, gate }: { review: AlbumTwinsReview; gate: WriteGate }) {
  const t = useT();
  const playlists = usePlaylistsStore((s) => s.playlists);
  const notes = useNoteBatcher();
  const untitledPlaylist = t((d) => d.playlists.untitled);
  const playlistName = useCallback(
    (id: number) => playlists.find((p) => p.id === id)?.name ?? untitledPlaylist,
    [playlists, untitledPlaylist],
  );
  const { twins, possible } = splitSections(review.items);

  const card = (item: TwinItem) => {
    if (item.kind === "merged") {
      const key = item.landed.group.key;
      return <MergedTwinCard key={`merged:${key}`} landed={item.landed} onUndo={() => void review.undoOne(key)} />;
    }
    const group = item.group;
    const keeperId = keeperOf(group, review.keepers);
    return (
      <TwinGroupCard
        key={group.key}
        group={group}
        albums={review.albums}
        members={review.members}
        manual={review.manual}
        keeperId={keeperId}
        preview={previewFor(review.previews.get(group.key), keeperId)}
        playlistName={playlistName}
        notes={notes}
        ticked={isTicked(group, review.ticks)}
        gate={gate}
        busy={review.busy != null}
        onKeep={(albumId) => review.setKeeper(group.key, albumId)}
        onTick={(on) => review.toggleTick(group, on)}
        onMerge={() => void review.mergeOne(group)}
        onDismiss={() => void review.dismiss(group)}
      />
    );
  };

  const section = (label: string, why: string, items: TwinItem[]) =>
    items.length === 0 ? null : (
      <>
        <div className={styles.sectionLabel}>
          <span>{label}</span>
          <span className={styles.sectionWhy}>{why}</span>
        </div>
        {items.map(card)}
      </>
    );

  const touched = review.dismissed.length > 0 || review.items.some((i) => i.kind === "merged");
  const empty = review.manual
    ? t((d) => d.albumTwins.pickedGone)
    : touched
      ? t((d) => d.albumTwins.emptyLeft)
      : t((d) => d.albumTwins.empty);

  return (
    <div className={styles.sets}>
      {review.batch ? <MergeAllBanner batch={review.batch} onUndoAll={() => void review.undoAll()} /> : null}
      {review.items.length === 0 ? <p className={styles.empty}>{empty}</p> : null}
      {review.manual ? (
        review.items.map(card)
      ) : (
        <>
          {section(t((d) => d.albumTwins.sectionTwins), t((d) => d.albumTwins.sectionTwinsWhy), twins)}
          {section(t((d) => d.albumTwins.sectionPossible), t((d) => d.albumTwins.sectionPossibleWhy), possible)}
        </>
      )}
      <DismissedSection
        rows={review.dismissed.map((group) => ({
          key: group.key,
          title: group.title,
          artist: group.artist ?? t((d) => d.albumTwins.dismissedNoArtist),
          count: t((d) => d.albumTwins.albumsCount, { n: group.albumIds.length }),
        }))}
        label={t((d) => d.albumTwins.dismissed, { n: review.dismissed.length })}
        restoreLabel={t((d) => d.albumTwins.restore)}
        onRestore={review.restore}
      />
    </div>
  );
}
