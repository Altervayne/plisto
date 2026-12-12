// -- Framework Imports --
import { useState } from "react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { CoverActions } from "../common/CoverActions/CoverActions";
import { CoverProvenance } from "../covers/CoverProvenance";
import { QuietButton } from "../common/QuietButton";
import { StaffSpinner } from "../scan/StaffSpinner";

// -- Hook Imports --
import { useTrackCover } from "./useTrackCover";
import { useCoverProvenance } from "../covers/useCoverProvenance";
import { usePickerClosed } from "../covers/usePickerClosed";

// -- State Imports --
import { useAlbumIndex } from "../../state/organize/store";
import { openCoverPicker } from "../../state/covers/pickerStore";

// -- Utils Imports --
import { readCover } from "../../lib/ipc";
import { albumPickerTarget, trackPickerTarget } from "../covers/coverTargets";

// -- Type Imports --
import type { TrackRow } from "../../types";
import type { CandidateView, CoverView } from "./useTrackCover";

// -- i18n Imports --
import { useT } from "../../i18n";
import type { Translate } from "../../i18n";

// -- Style Imports --
import styles from "./TrackDetailCover.module.css";

/** The trailing filename of a path, split on either separator so it reads on every platform. */
function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** A default save name for the cover: the track's filename stem with the art's real extension. */
function coverSaveName(filename: string, ext: string): string {
  const stem = filename.replace(/\.[^.]+$/, "");
  return `${stem || filename}.${ext}`;
}

/** The provenance line for the resolved cover, naming the folder image when one is showing. */
function provenanceOf(cover: CoverView, candidates: CandidateView[], t: Translate): string {
  switch (cover.source) {
    case "embedded":
      return t((d) => d.cover.embedded);
    case "adjacent": {
      const adjacent = candidates.find((c) => c.source === "adjacent");
      const origin = adjacent?.originPath;
      return origin
        ? t((d) => d.cover.inFolder, { name: fileName(origin) })
        : t((d) => d.cover.inFolderPlain);
    }
    case "imported":
    case "library":
      return t((d) => d.cover.imported);
    case "automatic":
      return t((d) => d.coverLibrary.prov.automatic);
  }
}

/** A short label for a candidate in the strip: the source, or the adjacent image's filename. */
function candidateLabelOf(candidate: CandidateView, t: Translate): string {
  if (candidate.source === "embedded") return t((d) => d.cover.embedded);
  if (candidate.source === "adjacent" && candidate.originPath) {
    return fileName(candidate.originPath);
  }
  return t((d) => d.cover.addedByYou);
}

/**
 * The cover surface at the top of the detail peek: the resolved art (glass Change cover on hover) or a
 * sunken Add-cover recess, both opening the cover picker, its provenance with the actions that fit, the
 * other available sources, and Remove for a cover the user added. A track filed into an album wears the
 * album's cover, so its picker and provenance act on the album unless the track has a cover of its own.
 * All cover logic lives in the hook; this only renders and wires the actions.
 */
export function TrackDetailCover({
  track,
  keepOwn = false,
}: {
  track: TrackRow;
  keepOwn?: boolean;
}) {
  // Bumped when the picker closes, so the hook rereads the cover the picker may have changed.
  const [rev, setRev] = useState(0);
  const { cover, candidates, loading, assigning, error, applyCandidate, remove, saveToDisk } = useTrackCover(
    track.id,
    keepOwn,
    rev,
  );
  const t = useT();
  const untitled = t((d) => d.albums.untitled);
  const album = useAlbumIndex().get(track.id);

  const ownTarget = trackPickerTarget(
    track.id,
    track.title_edit ?? track.raw_title ?? track.filename,
    track.artist_edit ?? track.raw_artist ?? "",
  );
  const albumTarget = album ? albumPickerTarget(album, untitled) : null;
  const readShown = () => readCover(track.id, "detail", keepOwn);
  const shownSrc = cover?.src ?? null;
  const ownProvenance = useCoverProvenance({ kind: "tracks", ids: [track.id] }, readShown, shownSrc);
  const albumProvenance = useCoverProvenance(album ? { kind: "album", id: album.id } : null, readShown, shownSrc);
  // The item whose cover is shown: the track when it has a cover of its own or is loose, else its album.
  const viaAlbum = albumTarget != null && ownProvenance.state?.cover_id == null;
  const pickerTarget = viaAlbum ? albumTarget : ownTarget;
  const provenance = viaAlbum ? albumProvenance : ownProvenance;
  const changed = () => {
    setRev((n) => n + 1);
    ownProvenance.reload();
    albumProvenance.reload();
  };
  usePickerClosed(changed);
  const openPicker = () => openCoverPicker(pickerTarget);

  // Loading has its own surface: a quiet, non-interactive slot while the resolve is in flight, so the
  // peek never claims "no cover found" before the cover has had a chance to arrive.
  const showLoading = loading && !cover;

  return (
    <section className={styles.section} aria-label={t((d) => d.cover.trackLabel)}>
      {assigning ? (
        // An assign/remove for this track is running: hold the current art (or the empty recess) under a
        // scrimmed staff spinner, and drop the actions so the picker can't be re-fired mid-flight.
        <div className={styles.slot} aria-busy="true">
          <Cover src={cover?.src ?? null} alt="" />
          <span className={styles.loading} aria-hidden="true">
            <StaffSpinner />
          </span>
        </div>
      ) : cover ? (
        <div className={styles.slot}>
          <Cover src={cover.src} alt="" />
          <CoverActions
            actions={[{ label: t((d) => d.coverLibrary.slot.change), onClick: openPicker }]}
          />
        </div>
      ) : showLoading ? (
        <div className={styles.slot} aria-busy="true">
          <Cover src={null} />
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

      {assigning ? (
        <p className={styles.provenance}>{t((d) => d.cover.loading)}</p>
      ) : cover && provenance.view ? (
        <CoverProvenance
          target={pickerTarget}
          view={provenance.view}
          plain={provenanceOf(cover, candidates, t)}
          onChanged={changed}
        />
      ) : cover ? (
        <p className={styles.provenance}>{provenanceOf(cover, candidates, t)}</p>
      ) : showLoading ? (
        <p className={styles.provenance}>{t((d) => d.cover.loading)}</p>
      ) : (
        <p className={styles.provenance}>{t((d) => d.cover.none)}</p>
      )}

      {error ? <p className={styles.error}>{error}</p> : null}

      {candidates.length > 0 ? (
        <ul className={styles.candidates}>
          {candidates.map((candidate) => (
            <li key={candidate.src} className={styles.candidate}>
              <span className={styles.candidateThumb}>
                <Cover src={candidate.src} alt="" />
              </span>
              <span className={styles.candidateLabel}>{candidateLabelOf(candidate, t)}</span>
              {candidate.source === "adjacent" && candidate.originPath ? (
                <QuietButton onClick={() => void applyCandidate(candidate)}>
                  {t((d) => d.cover.useThis)}
                </QuietButton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {cover ? (
        <QuietButton
          onClick={() =>
            void saveToDisk((ext) => coverSaveName(track.filename, ext), t((d) => d.cover.saveError))
          }
        >
          {t((d) => d.cover.saveToDisk)}
        </QuietButton>
      ) : null}

      {cover?.source === "imported" ? (
        <QuietButton onClick={() => void remove()}>{t((d) => d.cover.removeAdded)}</QuietButton>
      ) : null}

      <p className={styles.safety}>{t((d) => d.cover.embedNote)}</p>
    </section>
  );
}
