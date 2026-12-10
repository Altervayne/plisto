// -- Utils Imports --
import { RAIL_LETTERS } from "./browseOrder";
import { groupLabelText, monthShort } from "./groupLabelText";

// -- Type Imports --
import type { BrowseOrder } from "./browseOrder";
import type { Translate } from "../../../i18n";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./BrowseRail.module.css";

/** One place in a fixed run: its rail key, the text shown, and a fuller spoken name when it differs. */
interface Slot {
  key: string;
  text: string;
  name?: string;
}

const LETTER_SLOTS: Slot[] = RAIL_LETTERS.map((letter) => ({ key: letter, text: letter }));

/** January to December as initials, keyed by month number like the month grouping's rail keys. */
function monthSlots(t: Translate): Slot[] {
  return Array.from({ length: 12 }, (_, i) => {
    const name = monthShort(i + 1, t);
    return { key: String(i + 1), text: name.charAt(0).toUpperCase(), name };
  });
}

/**
 * The jump rail under the shelf. Ungrouped or by artist it is the full `#` and A-Z run, and by month the
 * twelve month initials; a place with no record is dimmed in place so the run never shifts. Any other
 * grouping lists the group names. The entry holding the focus is marked.
 */
export function BrowseRail({
  order,
  focus,
  nowYear,
  onJump,
}: {
  order: BrowseOrder;
  focus: number;
  nowYear: number;
  onJump: (index: number) => void;
}) {
  const t = useT();
  const current = order.railKey[focus];

  if (!order.letters && order.by !== "month") {
    return (
      <div
        className={`${styles.rail} ${styles.names}`}
        role="group"
        aria-label={t((d) => d.collection.browseRailGroups)}
      >
        {order.rail.map((entry) => (
          <button
            key={entry.key}
            type="button"
            className={entry.key === current ? `${styles.entry} ${styles.current}` : styles.entry}
            aria-current={entry.key === current || undefined}
            onClick={() => onJump(entry.index)}
          >
            {entry.label ? groupLabelText(entry.label, t, nowYear) : entry.key}
          </button>
        ))}
      </div>
    );
  }

  const present = new Map(order.rail.map((entry) => [entry.key, entry.index]));
  const months = order.by === "month";
  return (
    <div
      className={styles.rail}
      role="group"
      aria-label={t((d) => (months ? d.collection.browseRailGroups : d.collection.browseRailLetters))}
    >
      {(months ? monthSlots(t) : LETTER_SLOTS).map((slot) => {
        const index = present.get(slot.key);
        if (index === undefined) {
          return (
            <span key={slot.key} className={`${styles.entry} ${styles.off}`} aria-hidden="true">
              {slot.text}
            </span>
          );
        }
        return (
          <button
            key={slot.key}
            type="button"
            className={slot.key === current ? `${styles.entry} ${styles.current}` : styles.entry}
            aria-current={slot.key === current || undefined}
            aria-label={slot.name}
            onClick={() => onJump(index)}
          >
            {slot.text}
          </button>
        );
      })}
    </div>
  );
}
