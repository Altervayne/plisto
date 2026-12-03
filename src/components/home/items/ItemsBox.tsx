// -- Framework Imports --
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

// -- Component Imports --
import { CardsLayout } from "./CardsLayout";
import { FeatureLayout } from "./FeatureLayout";
import { ListLayout } from "./ListLayout";

// -- Hook Imports --
import { useItemActions } from "./useItemActions";

// -- Unit Imports --
import { fitItems } from "./itemFit";

// -- Type Imports --
import type { BoxSize, LayoutKind } from "../boxCatalog";
import type { HomeItem } from "./homeItem";
import type { NavTarget } from "../../shell/navVisibility";

// -- Style Imports --
import home from "../HomeBox.module.css";
import styles from "./ItemsBox.module.css";

/**
 * A list box: the micro-label head with an optional See all (or a head of the caller's own), an optional
 * lead line, then the items drawn in the box's layout. It measures its body and fits whole items to it, so the
 * size is the count and a
 * hovered cover's lift is never clipped; a box that scrolls shows them all instead. With no items it
 * shows its one-line invite, or the caller's own empty body. A click plays or opens per the player (`useItemActions`).
 */
export function ItemsBox({
  label,
  icon,
  head,
  empty,
  items,
  layout,
  size,
  invite,
  seeAllLabel,
  onSeeAll,
  lead,
  overflow = "fit",
  onNavigate,
  context,
  extra,
  badge,
  note,
}: {
  label: string;
  icon?: ReactNode;
  /** Replaces the label and See all row. */
  head?: ReactNode;
  /** Replaces the invite when there are no items. */
  empty?: ReactNode;
  items: HomeItem[];
  layout: LayoutKind;
  size: BoxSize;
  invite: string;
  seeAllLabel?: string;
  onSeeAll?: () => void;
  lead?: ReactNode;
  overflow?: "fit" | "scroll";
  onNavigate: (target: NavTarget) => void;
  /** A feature's context line; the item's own reading when absent. */
  context?: (item: HomeItem) => string | undefined;
  /** A list row's extra column; the item's own reading when absent. */
  extra?: (item: HomeItem) => string | null;
  badge?: (item: HomeItem) => string | null;
  /** A tile's last tooltip line. */
  note?: (item: HomeItem) => string | null;
}) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [body, setBody] = useState({ width: 0, height: 0 });
  const actions = useItemActions(onNavigate);

  // Measure the area under the head, not the layout inside it: what the fit gates never changes the
  // area's own size, so the count cannot oscillate.
  useLayoutEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const measure = () => setBody({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scroll = overflow === "scroll";
  const fit = fitItems(layout, body, size, items.length, scroll);
  const shared = {
    items,
    fit,
    scroll,
    disc: actions.plays,
    onActivate: actions.activate,
    context,
    extra,
    badge,
    note,
  };

  let drawn: ReactNode;
  if (items.length === 0) drawn = empty ?? <span className={home.invite}>{invite}</span>;
  else if (fit.shape === "list") drawn = <ListLayout {...shared} />;
  else if (fit.shape === "cards") drawn = <CardsLayout {...shared} />;
  else drawn = <FeatureLayout {...shared} />;

  return (
    <div className={home.preview} data-layout={layout}>
      {head ?? (
        <div className={home.head}>
          <span className={home.label}>
            {icon}
            {label}
          </span>
          {onSeeAll && seeAllLabel && items.length > 0 ? (
            // Arrange hides it: the box is a drag object there and a See all would sit under remove.
            <button type="button" className={home.seeAll} data-arrange-hidden="" onClick={onSeeAll}>
              {seeAllLabel}
            </button>
          ) : null}
        </div>
      )}
      {lead}
      <div className={styles.measure} ref={bodyRef}>
        {drawn}
      </div>
    </div>
  );
}
