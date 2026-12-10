// -- Component Imports --
import { Switch } from "../common/Switch/Switch";
import { SettingRow } from "./SettingRow";

// -- State Imports --
import { usePreferencesLoaded } from "../../state/preferences/store";
import { useSetYearEnabled, useYearEnabled } from "../../state/year/yearPrefs";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SettingsView.module.css";

/**
 * The Playback switch for Year in Plisto, beside Play history, which it is built from. Off hides every
 * door to the look-back; the plays keep being recorded and nothing is deleted.
 */
export function YearSwitchRow() {
  const t = useT();
  const on = useYearEnabled();
  const setOn = useSetYearEnabled();
  const loaded = usePreferencesLoaded();
  const label = t((d) => d.year.settings.label);

  return (
    <SettingRow id="yearInPlisto" className={styles.pref}>
      <div className={styles.row}>
        <span className={styles.rowLabel}>{label}</span>
        <Switch checked={on} onChange={setOn} label={label} disabled={!loaded} />
      </div>
      <p className={styles.helper}>
        {t((d) => (on ? d.year.settings.helperOn : d.year.settings.helperOff))}
      </p>
    </SettingRow>
  );
}
