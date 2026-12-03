// -- Component Imports --
import { SegmentedControl } from "../common/SegmentedControl";
import { Switch } from "../common/Switch/Switch";
import { SettingRow } from "./SettingRow";

// -- State Imports --
import { useAppStore } from "../../state/store";
import { useSoundActions, useSoundSettings } from "../../state/sound/useSoundSettings";
import { useLoudnessCoverage } from "../../state/sound/useLoudnessCoverage";

// -- Utils Imports --
import { deriveCoverageState } from "../../state/sound/coverageState";
import { coverageText } from "../../state/sound/coverageText";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { Segment } from "../common/SegmentedControl";
import type { LevellingMode } from "../../state/sound/settings";

// -- Style Imports --
import styles from "./SettingsView.module.css";
import soundStyles from "./SoundSection.module.css";

/**
 * The loudness levelling setting: the switch with its one-line explanation, then the coverage status,
 * the measuring progress bar (grey while a scan holds the worker back), and a closing note per state.
 */
export function LevellingBlock() {
  const { levelling, levellingMode } = useSoundSettings();
  const on = levelling !== "off";
  const { setLevelling, setLevellingMode } = useSoundActions();
  const scanning = useAppStore((s) => s.scan.status === "scanning");
  const coverage = useLoudnessCoverage(on);
  const t = useT();

  const state = deriveCoverageState(on, scanning, coverage);
  const text = coverageText(state, coverage, t);

  // The row stays in place while levelling is off, so the settings finder always has its anchor.
  const modeSegments: Segment<LevellingMode>[] = [
    { value: "smart", label: t((d) => d.sound.levellingModeSmart), disabled: !on },
    { value: "album", label: t((d) => d.sound.levellingModeAlbum), disabled: !on },
    { value: "track", label: t((d) => d.sound.levellingModeTrack), disabled: !on },
  ];
  const modeHelper = {
    smart: t((d) => d.sound.levellingSmartHelper),
    album: t((d) => d.sound.levellingAlbumHelper),
    track: t((d) => d.sound.levellingTrackHelper),
  }[levellingMode];

  return (
    <>
      <SettingRow id="levelLoudness" className={styles.pref}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{t((d) => d.sound.levelLoudness)}</span>
          <span className={styles.control}>
            <Switch
              checked={on}
              onChange={setLevelling}
              label={t((d) => d.sound.levelLoudness)}
            />
          </span>
        </div>
        <p className={styles.helper}>{t((d) => d.sound.levellingHelper)}</p>
      </SettingRow>

      <SettingRow id="levellingMode" className={styles.pref}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{t((d) => d.sound.levellingMode)}</span>
          <span className={styles.control}>
            <SegmentedControl
              segments={modeSegments}
              value={levellingMode}
              onChange={setLevellingMode}
              label={t((d) => d.sound.levellingMode)}
            />
          </span>
        </div>
        <p className={styles.helper}>{modeHelper}</p>
      </SettingRow>

      {text.status && <p className={styles.helper}>{text.status}</p>}
      {text.progress && (
        <div className={soundStyles.progress} data-paused={state === "paused" || undefined}>
          <span className={styles.helper}>{text.progress.text}</span>
          <div className={soundStyles.track}>
            <i style={{ width: `${(text.progress.fraction * 100).toFixed(1)}%` }} />
          </div>
        </div>
      )}
      {text.note && <p className={styles.helper}>{text.note}</p>}
    </>
  );
}
