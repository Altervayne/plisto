// -- Component Imports --
import { ItemTile } from "./ItemTile";
import { ScrollStrip } from "./ScrollStrip";

// -- Type Imports --
import type { LayoutProps } from "./FeatureLayout";

// -- Style Imports --
import styles from "./ItemsBox.module.css";

/**
 * Cards above one row: one row of large cover cards, centred in the body, their size set by the height
 * the fit read. Cards stay a row as the box grows taller; the covers grow instead, up to their cap.
 */
export function CardsLayout({ items, fit, scroll, disc, onActivate, badge, note }: LayoutProps) {
  const cards = items.slice(0, fit.count).map((item) => (
    <ItemTile
      key={item.key}
      item={item}
      disc={disc}
      badge={badge?.(item)}
      note={note?.(item)}
      edge={fit.cardSize}
      onActivate={onActivate}
    />
  ));

  return (
    <div className={styles.body}>
      {scroll ? <ScrollStrip>{cards}</ScrollStrip> : <div className={styles.cards}>{cards}</div>}
    </div>
  );
}
