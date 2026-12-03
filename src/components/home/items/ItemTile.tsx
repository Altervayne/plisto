// -- Component Imports --
import { Tooltip } from "../../common/Tooltip/Tooltip";
import { GoneTag, ItemCover } from "./ItemCover";

// -- Unit Imports --
import { itemLabel } from "./homeItem";

// -- Type Imports --
import type { HomeItem } from "./homeItem";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./ItemTile.module.css";

/**
 * A cover over its title and artist: the strip's tile, or a large card when `edge` sizes it. The whole
 * tile is one button; a gone item stays focusable for its tooltip but never activates. The tooltip
 * carries the full title, artist and album, since the caption clips both lines.
 */
export function ItemTile({
  item,
  disc,
  badge,
  note,
  edge,
  onActivate,
}: {
  item: HomeItem;
  disc: boolean;
  badge?: string | null;
  /** A last line in the hover tooltip, under the artist and album. */
  note?: string | null;
  edge?: number;
  onActivate: (item: HomeItem) => void;
}) {
  const t = useT();
  const tip = (
    <span className={styles.tip}>
      <span className={styles.tipTitle}>{item.title}</span>
      {item.artist ? <span className={styles.tipLine}>{item.artist}</span> : null}
      {item.album ? <span className={styles.tipLine}>{item.album}</span> : null}
      {note ? <span className={styles.tipLine}>{note}</span> : null}
    </span>
  );

  return (
    <Tooltip label={tip}>
      <button
        type="button"
        className={styles.tile}
        style={edge ? { width: edge } : undefined}
        aria-label={itemLabel(item, t)}
        aria-disabled={item.gone ? true : undefined}
        data-gone={item.gone ? "" : undefined}
        onClick={item.gone ? undefined : () => onActivate(item)}
      >
        <ItemCover item={item} variant={edge ? "card" : "tile"} disc={disc} badge={badge} edge={edge} />
        <span className={styles.meta}>
          <span className={styles.title}>{item.title}</span>
          <span className={styles.sub}>
            {item.gone ? <GoneTag /> : null}
            {item.artist}
          </span>
        </span>
      </button>
    </Tooltip>
  );
}
