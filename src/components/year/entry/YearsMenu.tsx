// -- Framework Imports --
import { useRef, useState } from "react";
import type { MouseEvent } from "react";

// -- Icon Imports --
import { ChevronDown } from "lucide-react";

// -- Component Imports --
import { ContextMenu } from "../../common/ContextMenu";
import { DoorGlyph } from "./DoorGlyph";

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- State Imports --
import { isRunning } from "../../../state/year/yearWindow";
import { yearNow } from "../../../state/year/yearClock";

// -- Type Imports --
import type { MenuEntry } from "../../common/ContextMenu";
import type { YearSummary } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearDoor.module.css";

/**
 * The door when two or more years have plays: "Your years" opens a menu of them, newest first, each with
 * its sleeve and play count. The current year reads "so far". Opening a year lands on its page.
 */
export function YearsMenu({
  years,
  dot,
  onOpen,
}: {
  years: readonly YearSummary[];
  dot: boolean;
  onOpen: (year: number) => void;
}) {
  const t = useT();
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  // A press on the trigger closes an open menu through its outside-press, so the click must not reopen it.
  const pressedOpen = useRef(false);

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (pressedOpen.current) {
      pressedOpen.current = false;
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setSpot({ x: rect.right, y: rect.bottom + 6 });
    setOpen(true);
  };

  const now = yearNow();
  const items: MenuEntry[] = years.map((entry) => ({
    icon: <DoorGlyph year={entry.year} />,
    label: isRunning(entry.year, now) ? t((d) => d.year.door.running, { year: entry.year }) : String(entry.year),
    hint: formatCount(entry.plays),
    onSelect: () => onOpen(entry.year),
  }));

  return (
    <>
      <button
        type="button"
        className={styles.door}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerDown={() => {
          pressedOpen.current = open;
        }}
        onClick={openMenu}
      >
        <DoorGlyph year={years[0]!.year} />
        {t((d) => d.year.door.years)}
        {dot ? <span className={styles.dot} role="img" aria-label={t((d) => d.year.door.unopened)} /> : null}
        <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <ContextMenu
        open={open}
        x={spot?.x ?? 0}
        y={spot?.y ?? 0}
        onClose={() => setOpen(false)}
        ariaLabel={t((d) => d.year.door.menuLabel)}
        items={items}
        forceFlip={{ x: true }}
      />
    </>
  );
}
