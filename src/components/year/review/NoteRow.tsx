// -- Icon Imports --
import { MicVocal } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";
import { VisualizerGlyph } from "../../player/visualizers/VisualizerGlyph";
import { NightStrip } from "../charts/NightStrip";

// -- Hook Imports --
import { useAlbumCover } from "../../albums/useAlbumCover";

// -- Type Imports --
import type { NoteArt, NoteView } from "./noteText";
import type { VisualizerKind } from "../../../state/player/visualizerKind";

// -- Style Imports --
import styles from "./LinerNotes.module.css";

function AlbumArt({ albumId }: { albumId: number }) {
  return <Cover src={useAlbumCover(albumId, "thumb").src} alt="" />;
}

/** The note's art slot: an album cover, a glyph, or the placeholder recess when the album is gone. */
function Art({ art }: { art: NoteArt | null }) {
  if (!art) return <span />;
  if (art.kind === "album") {
    return <span className={styles.art}>{art.albumId != null ? <AlbumArt albumId={art.albumId} /> : <Cover src={null} />}</span>;
  }
  return (
    <span className={`${styles.art} ${styles.glyph}`}>
      {art.kind === "visualizer" ? (
        <VisualizerGlyph kind={art.visualizerKind as VisualizerKind} size={20} />
      ) : (
        <MicVocal size={20} strokeWidth={1.8} aria-hidden="true" />
      )}
    </span>
  );
}

/** One liner note: its number, art, kind, name, line and figure; a quiet note is a name only. */
export function NoteRow({ note, no }: { note: NoteView; no: number | null }) {
  if (note.quiet) {
    return (
      <div className={`${styles.note} ${styles.quiet}`}>
        <span className={styles.no} />
        <span />
        <div className={styles.text}>
          <div className={styles.kind}>{note.label}</div>
          <div className={styles.what}>{note.what}</div>
        </div>
        <span />
      </div>
    );
  }
  return (
    <div className={styles.note}>
      <span className={styles.no}>{no}</span>
      <Art art={note.art} />
      <div className={styles.text}>
        <div className={styles.kind}>{note.label}</div>
        <div className={styles.what}>{note.what}</div>
        {note.line ? <div className={styles.line}>{note.line}</div> : null}
        {note.night ? (
          <div className={styles.night}>
            <NightStrip startAt={note.night.startAt} endAt={note.night.endAt} tracks={note.night.tracks} />
          </div>
        ) : null}
      </div>
      <span className={styles.right}>{note.right}</span>
    </div>
  );
}
