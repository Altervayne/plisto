// -- Framework Imports --
import { useState } from "react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { CoverActions } from "../common/CoverActions/CoverActions";
import { CoverProvenance } from "../covers/CoverProvenance";

// -- Hook Imports --
import { useAlbumCover } from "./useAlbumCover";
import { useCoverProvenance } from "../covers/useCoverProvenance";
import { usePickerClosed } from "../covers/usePickerClosed";

// -- State Imports --
import { useAlbum, useRemoveAlbumCover } from "../../state/organize/store";
import { openCoverPicker } from "../../state/covers/pickerStore";

// -- Utils Imports --
import { albumCovers, isNotReady } from "../../lib/ipc";
import { albumPickerTarget } from "../covers/coverTargets";
import { plainProvenance } from "../covers/plainProvenance";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./AlbumCoverField.module.css";

/**
 * The album cover slot at the top of the drawer: the resolved art with a glass Change cover on hover, or a
 * sunken Add-cover recess when the album has none; both open the cover picker. The resolved cover is the
 * bound one, else a member track's art or the album's automatic cover - the backend decides; this only
 * renders. Its provenance line says which and offers Keep it, Change, Clear or Show your art. Remove shows
 * only when a cover is actually bound (`hasCover`), never over a member-track fallback, and drops the
 * album back to that fallback.
 */
export function AlbumCoverField({ albumId, hasCover }: { albumId: number; hasCover: boolean }) {
  const { src, reload } = useAlbumCover(albumId, "detail");
  const album = useAlbum(albumId);
  const removeAlbumCover = useRemoveAlbumCover();
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  const target = albumPickerTarget(
    album ?? { id: albumId, kind: "album", title: null, album_artist: null },
    t((d) => d.albums.untitled),
  );
  const provenance = useCoverProvenance(
    { kind: "album", id: albumId },
    () => albumCovers([albumId], "detail").then((entries) => entries[0]?.cover ?? null),
    src,
  );
  usePickerClosed(() => {
    reload();
    provenance.reload();
  });

  const openPicker = () => openCoverPicker(target);

  const remove = async () => {
    try {
      await removeAlbumCover(albumId);
      reload();
    } catch (e) {
      if (!isNotReady(e)) setError(t((d) => d.cover.setError));
    }
  };

  const changed = () => {
    reload();
    provenance.reload();
  };

  return (
    <section className={styles.section} aria-label={t((d) => d.cover.albumLabel)}>
      {src ? (
        <div className={styles.slot}>
          <Cover src={src} alt="" />
          <CoverActions
            actions={[{ label: t((d) => d.coverLibrary.slot.change), onClick: openPicker }]}
            remove={
              hasCover ? { label: t((d) => d.cover.remove), onClick: () => void remove() } : undefined
            }
          />
        </div>
      ) : (
        <button
          type="button"
          className={styles.addSlot}
          onClick={openPicker}
          aria-label={t((d) => d.cover.add)}
        >
          <Cover src={null} />
          <span className={styles.addHint}>{t((d) => d.cover.add)}</span>
        </button>
      )}

      {src && provenance.view ? (
        <CoverProvenance
          target={target}
          view={provenance.view}
          plain={plainProvenance(provenance.view.kind, t)}
          onChanged={changed}
        />
      ) : null}

      {error ? <p className={styles.error}>{error}</p> : null}

      <p className={styles.safety}>{t((d) => d.cover.embedNote)}</p>
    </section>
  );
}
