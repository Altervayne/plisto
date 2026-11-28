// -- Component Imports --
import { Cover } from "../common/Cover/Cover";

// -- Hook Imports --
import { useTrackThumb } from "../covers/useTrackThumb";

// -- Type Imports --
import type { CSSProperties } from "react";
import type { LyricsEntry } from "../../state/lyrics/listModel";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./LyricsTrackRow.module.css";

/**
 * One row of the track list: cover, title, "artist - album" and the track's lyrics kind. `kindLabel` is
 * blank while the index has not examined the track. `dimmed` marks the row held after a save moved it
 * out of the active chip.
 */
export function LyricsTrackRow({
  id,
  entry,
  kindLabel,
  selected,
  dimmed,
  style,
  onSelect,
}: {
  id: string;
  entry: LyricsEntry;
  kindLabel: string;
  selected: boolean;
  dimmed: boolean;
  style: CSSProperties;
  onSelect: (id: number) => void;
}) {
  const t = useT();
  const thumb = useTrackThumb(entry.id);
  const meta = [entry.artist, entry.album].filter(Boolean).join(" \u00b7 ");
  const classes = [styles.row, selected ? styles.selected : "", dimmed ? styles.dimmed : ""].join(" ");
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={classes}
      style={style}
      onClick={() => onSelect(entry.id)}
    >
      <span className={styles.cover} aria-hidden="true">
        <Cover src={thumb} />
      </span>
      <span className={styles.text}>
        <span className={styles.titleLine}>
          <span className={styles.title} dir="auto">
            {entry.title}
          </span>
          {entry.missing ? <span className={styles.gone}>{t((d) => d.tracks.goneTag)}</span> : null}
        </span>
        <span className={styles.meta} dir="auto">
          {meta}
        </span>
      </span>
      <span className={`${styles.kind} ${entry.kind === "synced" ? styles.synced : ""}`}>{kindLabel}</span>
    </div>
  );
}
