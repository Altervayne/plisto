// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { GoneTag, ItemCover } from "./ItemCover";

// -- Unit Imports --
import { extraLine, itemLabel, rowLine } from "./homeItem";

// -- Utils Imports --
import { formatDuration, formatTotalLength } from "../../../lib/format";

// -- Type Imports --
import type { HomeItem } from "./homeItem";
import type { LayoutProps } from "./FeatureLayout";
import type { Translate } from "../../../i18n";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./ItemsBox.module.css";

/** A row's length: a track's time, a container's total. */
function lengthOf(item: HomeItem, t: Translate): string {
  if (item.durationSecs == null) return "";
  return item.kind === "album" ? formatTotalLength(item.durationSecs, t) : formatDuration(item.durationSecs);
}

/**
 * List: rows of a small cover, the title over its artist, the box's extra column and the length. A box
 * three columns wide adds the album column. The rows fit whole; a scrolling box scrolls them down.
 */
export function ListLayout({ items, fit, scroll, disc, onActivate, extra }: LayoutProps) {
  const t = useT();
  const rows = (
    <div className={`${styles.list} ${fit.wide ? styles.wide : ""}`}>
      {items.slice(0, fit.count).map((item) => (
        <button
          key={item.key}
          type="button"
          className={styles.row}
          aria-label={itemLabel(item, t)}
          aria-disabled={item.gone ? true : undefined}
          data-gone={item.gone ? "" : undefined}
          onClick={item.gone ? undefined : () => onActivate(item)}
        >
          <ItemCover item={item} variant="row" disc={disc} />
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>{item.title}</span>
            <span className={styles.rowSub}>
              {item.gone ? <GoneTag /> : null}
              {rowLine(item, t)}
            </span>
          </span>
          {fit.wide ? <span className={styles.rowAlbum}>{item.album ?? ""}</span> : null}
          <span className={styles.rowExtra}>{extra ? extra(item) : extraLine(item, t)}</span>
          <span className={styles.rowLength}>{lengthOf(item, t)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className={styles.body}>
      {scroll ? (
        <ScrollArea className={styles.listScroll} edgeFade>
          {rows}
        </ScrollArea>
      ) : (
        rows
      )}
    </div>
  );
}
