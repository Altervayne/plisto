// -- Component Imports --
import { SegmentedControl } from "../common/SegmentedControl";
import { SettingRow } from "./SettingRow";

// -- State Imports --
import { useAmbientCoverPosition, useSetAmbientCoverPosition } from "../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { Segment } from "../common/SegmentedControl";
import type { CoverPosition } from "../../state/preferences/store";

// -- Style Imports --
import styles from "./SettingsView.module.css";

/** The Playback row that places ambient mode's cover and title: centered, or top left. Karaoke overrides it. */
export function AmbientCoverPositionRow() {
  const t = useT();
  const position = useAmbientCoverPosition();
  const setPosition = useSetAmbientCoverPosition();
  const segments: Segment<CoverPosition>[] = [
    { value: "centered", label: t((d) => d.settings.coverCentered) },
    { value: "corner", label: t((d) => d.settings.coverCorner) },
  ];

  return (
    <SettingRow id="ambientCoverPosition" className={styles.pref}>
      <div className={styles.row}>
        <span className={styles.rowLabel}>{t((d) => d.settings.ambientCoverPosition)}</span>
        <span className={styles.control}>
          <SegmentedControl
            segments={segments}
            value={position}
            onChange={setPosition}
            label={t((d) => d.settings.ambientCoverPosition)}
          />
        </span>
      </div>
      <p className={styles.helper}>{t((d) => d.settings.ambientCoverPositionHelper)}</p>
    </SettingRow>
  );
}
