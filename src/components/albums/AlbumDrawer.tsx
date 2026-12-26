// -- Framework Imports --
import { useEffect } from "react";

// -- Component Imports --
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { QuietButton } from "../common/QuietButton";
import { EditableField } from "../common/EditableField/EditableField";
import { AlbumCoverField } from "./AlbumCoverField";
import { AlbumMetaFields } from "./AlbumMetaFields";
import { AlbumTrackList } from "./AlbumTrackList";
import { SingleSourceRow } from "./SingleSourceRow";
import { AlbumDeleteControl } from "./AlbumDeleteControl";
import { GenreTickView } from "./ticks/GenreTickView";

// -- Icon Imports --
import { Maximize2 } from "lucide-react";

// -- State Imports --
import { useCommitAlbumFields } from "../../state/organize/store";
import { useTicking } from "../../state/organize/genreTickStore";

// -- Type Imports --
import type { AlbumRow } from "../../types";
import type { MountState } from "../../hooks/useMountTransition";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./AlbumDrawer.module.css";

/**
 * Returns true when focus is in a text field, so an Escape there is the field's to handle (a revert),
 * not the drawer's to close.
 */
function editingField(): boolean {
  const el = document.activeElement;
  return (
    el instanceof HTMLElement &&
    (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)
  );
}

/**
 * The album edit drawer: the cover slot, the title hero, the metadata fields, and the track list, held
 * on the continuous ground by the edge veil like the read-only track peek. Fields auto-commit on blur
 * through the command engine. Escape closes the drawer, unless a field is focused - then it reverts the
 * field. A single reuses the shell with its multi-track region traded for one read-only source row, and
 * its delete relabelled to "Remove single". An album drawer also offers Open to the full-pane view.
 *
 * The wrapper snaps the panel to width; the drawer transform-fades over that space, keyed off the mount
 * state the shell stamps here.
 */
export function AlbumDrawer({
  album,
  onClose,
  onOpenFull,
  state,
}: {
  album: AlbumRow;
  onClose: () => void;
  onOpenFull?: (albumId: number) => void;
  state?: MountState;
}) {
  const commit = useCommitAlbumFields();
  const t = useT();
  const single = album.kind === "single";
  const ticking = useTicking(album.id);
  const fields = {
    title: album.title,
    album_artist: album.album_artist,
    year: album.year,
    genre: album.genre,
  };

  useEffect(() => {
    // Capture phase: this runs before a focused field handles Escape and blurs, so activeElement still
    // reads as the field and the drawer yields the key to it rather than closing.
    // A close consumes the key, so the shell never backs out on the same press.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || editingField()) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <aside
      className={styles.drawer}
      data-state={state}
      aria-label={single ? t((d) => d.singles.details) : t((d) => d.albums.details)}
    >
      <ScrollArea className={styles.scroll} contentClassName={styles.inner}>
        {ticking ? (
          <GenreTickView album={album} inDrawer />
        ) : (
          <>
            <div className={styles.head}>
              <div className={styles.titleWrap}>
                <EditableField
                  value={album.title ?? ""}
                  ariaLabel={t((d) => d.albums.albumTitle)}
                  placeholder={t((d) => d.albums.untitled)}
                  big
                  onCommit={(next) => commit(album.id, { ...fields, title: next === "" ? null : next })}
                />
              </div>
              <div className={styles.actions}>
                {onOpenFull && !single ? (
                  <QuietButton onClick={() => onOpenFull(album.id)} aria-label={t((d) => d.albums.open)}>
                    <Maximize2 size={15} strokeWidth={1.8} />
                    <span>{t((d) => d.albums.open)}</span>
                  </QuietButton>
                ) : null}
                <QuietButton onClick={onClose} aria-label={t((d) => d.common.closeDetails)}>
                  {t((d) => d.common.close)}
                </QuietButton>
              </div>
            </div>

            <AlbumCoverField albumId={album.id} hasCover={album.cover_id != null} />
            <AlbumMetaFields album={album} />

            <div className={styles.tracks}>
              {single ? (
                <>
                  <p className={styles.section}>{t((d) => d.singles.source)}</p>
                  <SingleSourceRow albumId={album.id} />
                </>
              ) : (
                <>
                  <p className={styles.section}>{t((d) => d.albums.tracks)}</p>
                  <AlbumTrackList albumId={album.id} />
                </>
              )}
            </div>

            <AlbumDeleteControl albumId={album.id} onDeleted={onClose} single={single} />
          </>
        )}
      </ScrollArea>
    </aside>
  );
}
