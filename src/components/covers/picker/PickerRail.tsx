// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";

// -- Icon Imports --
import { Clock, ImageIcon, Star } from "lucide-react";

// -- Type Imports --
import type { ReactNode } from "react";
import type { RailId } from "./pickerModel";

// -- Style Imports --
import styles from "./PickerRail.module.css";

export interface RailEntry {
  id: RailId;
  label: string;
  /** Blank for an entry with nothing to count yet. */
  count: number | "";
}

/**
 * The picker's rail: the user's own images, the whole library, the two lists, then one entry per style as
 * a jump list. `footer` is the pointer to the Covers screen, drawn only when the caller has somewhere to
 * send it.
 */
export function PickerRail({
  active,
  own,
  library,
  styleEntries,
  labels,
  footer,
  onSelect,
}: {
  active: RailId;
  own?: RailEntry;
  library: RailEntry[];
  styleEntries: RailEntry[];
  labels: { library: string; styles: string };
  footer?: ReactNode;
  onSelect: (id: RailId) => void;
}) {
  const row = (entry: RailEntry, icon?: ReactNode) => (
    <button
      key={entry.id}
      type="button"
      tabIndex={-1}
      className={entry.id === active ? `${styles.row} ${styles.on}` : styles.row}
      onClick={() => onSelect(entry.id)}
    >
      {icon}
      <span className={styles.label}>{entry.label}</span>
      <span className={styles.count}>{entry.count}</span>
    </button>
  );
  const icons: Record<string, ReactNode> = {
    fav: <Star size={13} strokeWidth={1.8} aria-hidden="true" />,
    recent: <Clock size={13} strokeWidth={1.8} aria-hidden="true" />,
  };

  return (
    <nav className={styles.rail}>
      <ScrollArea className={styles.scroll}>
        <div className={styles.list}>
          {own ? row(own, <ImageIcon size={13} strokeWidth={1.8} aria-hidden="true" />) : null}
          <span className={styles.gap}>{labels.library}</span>
          {library.map((entry) => row(entry, icons[entry.id]))}
          <span className={styles.gap}>{labels.styles}</span>
          {styleEntries.map((entry) => row(entry))}
        </div>
      </ScrollArea>
      {footer ? <div className={styles.foot}>{footer}</div> : null}
    </nav>
  );
}
