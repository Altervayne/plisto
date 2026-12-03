// -- Component Imports --
import { FeatureRow } from "../FeatureRow";
import { ItemTile } from "./ItemTile";
import { ScrollStrip } from "./ScrollStrip";

// -- Unit Imports --
import { FEATURE_HEIGHT } from "./itemFit";

// -- Type Imports --
import type { HomeItem } from "./homeItem";
import type { ItemFit } from "./itemFit";

// -- Style Imports --
import styles from "./ItemsBox.module.css";

/** What every layout draws with: the fit, the item reading, and the click. */
export interface LayoutProps {
  items: HomeItem[];
  fit: ItemFit;
  scroll: boolean;
  disc: boolean;
  onActivate: (item: HomeItem) => void;
  context?: (item: HomeItem) => string | undefined;
  badge?: (item: HomeItem) => string | null;
  note?: (item: HomeItem) => string | null;
  extra?: (item: HomeItem) => string | null;
}

/**
 * Feature: the first item leads as a wide feature row when the fit holds it, over whole rows of cover
 * tiles; without the lead it is the strip alone, which is also what Cards draws at one row. The lead tops
 * and the strip bottoms, so the slack the grid rows leave lands around the divider between them.
 */
export function FeatureLayout({ items, fit, scroll, disc, onActivate, context, badge, note }: LayoutProps) {
  const rest = (fit.lead ? items.slice(1) : items).slice(0, fit.count);
  const tiles = rest.map((item) => (
    <ItemTile
      key={item.key}
      item={item}
      disc={disc}
      badge={badge?.(item)}
      note={note?.(item)}
      onActivate={onActivate}
    />
  ));

  return (
    <div className={`${styles.body} ${fit.lead ? styles.featured : ""}`}>
      {fit.lead ? (
        <>
          <div className={styles.band} style={{ height: FEATURE_HEIGHT }}>
            <FeatureRow item={items[0]} context={context?.(items[0])} disc={disc} onActivate={onActivate} />
          </div>
          <span className={styles.divider} aria-hidden="true" />
        </>
      ) : null}
      {scroll ? <ScrollStrip>{tiles}</ScrollStrip> : <div className={styles.strip}>{tiles}</div>}
    </div>
  );
}
