// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Icon Imports --
import { Check, ImageIcon } from "lucide-react";

// -- Style Imports --
import wall from "./PickerWall.module.css";
import styles from "./PickerOwnRow.module.css";

/** A tile of the user's own: the art the item's files carry, or an image file chosen or dropped. */
export type OwnId = "own-art" | "own-file";

export interface OwnTile {
  id: OwnId;
  src: string | null;
  label: string;
  current: boolean;
}

/**
 * The Your images section at the head of the wall: the file tile, which opens the image dialog and
 * names the drop, then the item's own art and a chosen image as tiles like any cover.
 */
export function PickerOwnRow({
  heading,
  blurb,
  labels,
  tiles,
  focus,
  onChoose,
  onFocus,
  onUse,
}: {
  heading: string;
  blurb: string;
  labels: { choose: string; drop: string; file: string };
  tiles: OwnTile[];
  focus: string | null;
  onChoose: () => void;
  onFocus: (id: OwnId) => void;
  onUse: (id: OwnId) => void;
}) {
  return (
    <section className={wall.section} data-section="own">
      <div className={wall.head}>
        <span className={wall.label}>{heading}</span>
        <span className={wall.blurb}>{blurb}</span>
      </div>
      <div className={wall.grid} role="listbox" aria-label={heading}>
        <button type="button" className={`${wall.tile} ${styles.fileTile}`} onClick={onChoose}>
          <span className={styles.dropBox}>
            <ImageIcon size={24} strokeWidth={1.6} aria-hidden="true" />
            <span className={styles.choose}>{labels.choose}</span>
            <span className={styles.drop}>{labels.drop}</span>
          </span>
          <span className={wall.name}>{labels.file}</span>
        </button>
        {tiles.map((tile) => (
          <div
            key={tile.id}
            className={focus === tile.id ? `${wall.tile} ${wall.focus}` : wall.tile}
            role="option"
            aria-selected={focus === tile.id}
            onClick={() => onFocus(tile.id)}
            onDoubleClick={() => onUse(tile.id)}
          >
            <div className={wall.art}>
              <Cover src={tile.src} interactive />
              {tile.current ? (
                <span className={`${wall.badge} ${wall.check}`}>
                  <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                </span>
              ) : null}
            </div>
            <span className={wall.name}>{tile.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
