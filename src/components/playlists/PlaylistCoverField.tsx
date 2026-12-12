// -- Framework Imports --
import { useState } from "react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { CoverActions } from "../common/CoverActions/CoverActions";
import { CoverProvenance } from "../covers/CoverProvenance";

// -- Hook Imports --
import { usePlaylistCover } from "./usePlaylistCover";
import { useCoverProvenance } from "../covers/useCoverProvenance";
import { usePickerClosed } from "../covers/usePickerClosed";

// -- State Imports --
import { usePlaylist, useRemovePlaylistCover } from "../../state/playlists/store";
import { usePlaylistTrackCount } from "../../state/playlists/expansion";
import { openCoverPicker } from "../../state/covers/pickerStore";

// -- Utils Imports --
import { playlistCover } from "../../lib/ipc";
import { playlistPickerTarget } from "../covers/coverTargets";
import { plainProvenance } from "../covers/plainProvenance";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./PlaylistCoverField.module.css";

/**
 * The playlist cover slot in the header: the bound art with a glass Change cover on hover and a Remove
 * corner, or a sunken Add-cover recess when the playlist has none; both open the cover picker. A playlist
 * is never filled automatically and has no member-track fallback, so its provenance line only names a
 * cover the user set and offers Change and Clear.
 */
export function PlaylistCoverField({ playlistId }: { playlistId: number }) {
  const { src, reload } = usePlaylistCover(playlistId, "detail");
  const playlist = usePlaylist(playlistId);
  const trackCount = usePlaylistTrackCount(playlistId);
  const removeCover = useRemovePlaylistCover();
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  const target = playlistPickerTarget(
    playlistId,
    playlist?.name || t((d) => d.playlists.untitled),
    t((d) => d.playlists.trackCount, { n: trackCount }),
  );
  const provenance = useCoverProvenance(
    { kind: "playlist", id: playlistId },
    () => playlistCover(playlistId, "detail"),
    src,
  );
  const changed = () => {
    reload();
    provenance.reload();
  };
  usePickerClosed(changed);

  const openPicker = () => openCoverPicker(target);

  const remove = async () => {
    try {
      await removeCover(playlistId);
      reload();
    } catch {
      setError(t((d) => d.cover.setError));
    }
  };

  return (
    <section className={styles.section} aria-label={t((d) => d.cover.playlistLabel)}>
      {src ? (
        <div className={styles.slot}>
          <Cover src={src} alt="" />
          <CoverActions
            actions={[{ label: t((d) => d.coverLibrary.slot.change), onClick: openPicker }]}
            remove={{ label: t((d) => d.cover.remove), onClick: () => void remove() }}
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
    </section>
  );
}
