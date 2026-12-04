// -- Component Imports --
import { SegmentedControl } from "../common/SegmentedControl";
import { SettingRow } from "./SettingRow";

// -- State Imports --
import { usePlayerCoverPosition, useSetPlayerCoverPosition } from "../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { Segment } from "../common/SegmentedControl";
import type { CoverPosition } from "../../state/preferences/store";

// -- Style Imports --
import styles from "./SettingsView.module.css";

/** The Playback row that places the Player's cover and title: centered, or in the column's top left. */
export function CoverPositionRow() {
  const t = useT();
  const position = usePlayerCoverPosition();
  const setPosition = useSetPlayerCoverPosition();
  const segments: Segment<CoverPosition>[] = [
    { value: "centered", label: t((d) => d.settings.coverCentered) },
    { value: "corner", label: t((d) => d.settings.coverCorner) },
  ];

  return (
    <SettingRow id="coverPosition" className={styles.pref}>
      <div className={styles.row}>
        <span className={styles.rowLabel}>{t((d) => d.settings.coverPosition)}</span>
        <span className={styles.control}>
          <SegmentedControl
            segments={segments}
            value={position}
            onChange={setPosition}
            label={t((d) => d.settings.coverPosition)}
          />
        </span>
      </div>
      <p className={styles.helper}>{t((d) => d.settings.coverPositionHelper)}</p>
    </SettingRow>
  );
}
