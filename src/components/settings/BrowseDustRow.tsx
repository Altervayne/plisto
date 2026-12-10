// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { Switch } from "../common/Switch/Switch";
import { SettingRow } from "./SettingRow";
import { RecordDust } from "../collection/browse/dust/RecordDust";

// -- Hook Imports --
import { useAlbumCover } from "../albums/useAlbumCover";

// -- State Imports --
import { useBrowseFocusId } from "../../state/collection/store";
import { useOrganizeStore } from "../../state/organize/store";
import { useBrowseDust, usePreferencesLoaded, useSetBrowseDust } from "../../state/preferences/store";

// -- Utils Imports --
import { DUST } from "../collection/browse/dust/dustLevel";

// -- Type Imports --
import type { Translate } from "../../i18n";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SettingsView.module.css";
import own from "./BrowseDustRow.module.css";

/** The three looks the samples show: clean, light, heavy. */
const SAMPLES = [
  { level: 0, label: (t: Translate) => t((d) => d.settings.browseDustPlayed) },
  { level: DUST.lightLevel, label: (t: Translate) => t((d) => d.settings.browseDustLight) },
  { level: 1, label: (t: Translate) => t((d) => d.settings.browseDustHeavy) },
];

/**
 * The Playback switch for dust on Browse sleeves, after the other Browse rows. Three samples on one of
 * the library's own covers show what it does; switched off they show clean.
 */
export function BrowseDustRow() {
  const t = useT();
  const on = useBrowseDust();
  const setOn = useSetBrowseDust();
  const loaded = usePreferencesLoaded();
  const label = t((d) => d.settings.browseDust);

  return (
    <SettingRow id="browseDust" className={styles.pref}>
      <div className={styles.row}>
        <span className={styles.rowLabel}>{label}</span>
        <Switch checked={on} onChange={setOn} label={label} disabled={!loaded} />
      </div>
      <p className={styles.helper}>{t((d) => d.settings.browseDustHelper)}</p>
      <DustSamples on={on} />
    </SettingRow>
  );
}

/** The samples' cover: the album Browse rests on, else the first album with art. */
function useSampleAlbumId(): number | null {
  const focusId = useBrowseFocusId();
  const fallback = useOrganizeStore((s) => s.org.albums.find((a) => a.cover_id != null)?.id ?? null);
  const focusKnown = useOrganizeStore((s) => focusId != null && s.org.albums.some((a) => a.id === focusId));
  return focusKnown ? focusId : fallback;
}

function DustSamples({ on }: { on: boolean }) {
  const albumId = useSampleAlbumId();
  return albumId == null ? null : <SampleCovers albumId={albumId} on={on} />;
}

function SampleCovers({ albumId, on }: { albumId: number; on: boolean }) {
  const t = useT();
  const { src } = useAlbumCover(albumId, "grid");

  return (
    <div className={own.samples} aria-hidden="true">
      {SAMPLES.map((sample) => (
        <div key={sample.level} className={own.sample}>
          <div className={own.cover}>
            <Cover src={src} />
            {on && sample.level > 0 ? <RecordDust albumId={albumId} level={sample.level} wiped={false} /> : null}
          </div>
          <span className={own.label}>{sample.label(t)}</span>
        </div>
      ))}
    </div>
  );
}
