// -- Component Imports --
import { DoorGlyph } from "./DoorGlyph";
import { YearsMenu } from "./YearsMenu";

// -- State Imports --
import { useOpenYear } from "../../../state/year/useOpenYear";
import { useYearList } from "../../../state/year/useYearReview";
import { yearNow } from "../../../state/year/yearClock";
import { doorDot } from "../../../state/year/yearInvite";
import { useYearEnabled, useYearInvites } from "../../../state/year/yearPrefs";
import { doorModel } from "../../../state/year/yearWindow";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearDoor.module.css";

/**
 * The History header's way into the year look-back: "Your 2026" with its sleeve when one year has plays,
 * "Your years" as a menu when several do. An accent dot shows while a dismissed year was never opened.
 * Nothing renders while the look-back is switched off or the year list has not arrived.
 */
export function YearDoor() {
  const t = useT();
  const enabled = useYearEnabled();
  const list = useYearList();
  const invites = useYearInvites();
  const open = useOpenYear();
  if (!enabled || !list) return null;

  const door = doorModel(list, yearNow());
  const dot = door.years.some((year) => doorDot(invites, year));

  if (door.kind === "menu") {
    return <YearsMenu years={list.filter((entry) => door.years.includes(entry.year)).sort((a, b) => b.year - a.year)} dot={dot} onOpen={open} />;
  }
  return (
    <button type="button" className={styles.door} onClick={() => open(door.target)}>
      <DoorGlyph year={door.target} />
      {t((d) => d.year.door.year, { year: door.target })}
      {dot ? <span className={styles.dot} role="img" aria-label={t((d) => d.year.door.unopened)} /> : null}
    </button>
  );
}
