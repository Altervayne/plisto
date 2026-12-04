// -- Component Imports --
import { Switch } from "../common/Switch/Switch";
import { SettingRow } from "./SettingRow";

// -- State Imports --
import {
  useBrowseRecordSlide,
  useBrowseSnippet,
  usePreferencesLoaded,
  useSetBrowseRecordSlide,
  useSetBrowseSnippet,
} from "../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SettingsView.module.css";

/**
 * The two Playback switches for lingering on a Browse record: the slide, and the snippet that rides on it.
 * The snippet switch is disabled while the slide is off; its stored choice is kept.
 */
export function BrowseListenRows() {
  const t = useT();
  const slide = useBrowseRecordSlide();
  const setSlide = useSetBrowseRecordSlide();
  const snippet = useBrowseSnippet();
  const setSnippet = useSetBrowseSnippet();
  const loaded = usePreferencesLoaded();
  const slideLabel = t((d) => d.settings.browseRecordSlide);
  const snippetLabel = t((d) => d.settings.browseSnippet);

  return (
    <>
      <SettingRow id="browseRecordSlide" className={styles.pref}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{slideLabel}</span>
          <Switch checked={slide} onChange={setSlide} label={slideLabel} disabled={!loaded} />
        </div>
        <p className={styles.helper}>{t((d) => d.settings.browseRecordSlideHelper)}</p>
      </SettingRow>
      <SettingRow id="browseSnippet" className={styles.pref}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{snippetLabel}</span>
          <Switch checked={snippet} onChange={setSnippet} label={snippetLabel} disabled={!loaded || !slide} />
        </div>
        <p className={styles.helper}>{t((d) => d.settings.browseSnippetHelper)}</p>
      </SettingRow>
    </>
  );
}
