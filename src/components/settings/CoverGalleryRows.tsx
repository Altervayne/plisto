// -- Component Imports --
import { SegmentedControl, type Segment } from "../common/SegmentedControl";
import { Switch } from "../common/Switch/Switch";
import { SettingRow } from "./SettingRow";

// -- State Imports --
import {
  GALLERY_AFTER_MINUTES,
  useCoverGallery,
  useCoverGalleryAfter,
  usePreferencesLoaded,
  useSetCoverGallery,
  useSetCoverGalleryAfter,
  type GalleryAfter,
} from "../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SettingsView.module.css";
import own from "./CoverGalleryRows.module.css";

/**
 * The Playback "Idle" block: the cover gallery switch, and how long Plisto sits idle before it starts.
 * The wait stays on show while the gallery is off, its chips dimmed, and keeps its stored choice.
 */
export function CoverGalleryRows() {
  const t = useT();
  const on = useCoverGallery();
  const setOn = useSetCoverGallery();
  const after = useCoverGalleryAfter();
  const setAfter = useSetCoverGalleryAfter();
  const loaded = usePreferencesLoaded();
  const label = t((d) => d.comfort.gallery.title);
  const afterLabel = t((d) => d.comfort.gallery.startAfter);
  const segments: Segment<`${GalleryAfter}`>[] = GALLERY_AFTER_MINUTES.map((minutes) => ({
    value: `${minutes}`,
    label: t((d) => d.comfort.gallery.minutes, { n: minutes }),
    disabled: !on,
  }));

  return (
    <>
      <h3 className={styles.label}>{t((d) => d.comfort.gallery.idle)}</h3>
      <SettingRow id="coverGallery" className={styles.pref}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{label}</span>
          <Switch checked={on} onChange={setOn} label={label} disabled={!loaded} />
        </div>
        <p className={styles.helper}>{t((d) => d.comfort.gallery.helper)}</p>
      </SettingRow>
      <SettingRow id="coverGalleryAfter" className={`${styles.pref} ${own.indent}`}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>{afterLabel}</span>
          <span className={styles.control}>
            <SegmentedControl
              segments={segments}
              value={`${after}`}
              onChange={(value) => setAfter(Number(value) as GalleryAfter)}
              label={afterLabel}
            />
          </span>
        </div>
        <p className={styles.helper}>{t((d) => d.comfort.gallery.startAfterHelper)}</p>
      </SettingRow>
    </>
  );
}
