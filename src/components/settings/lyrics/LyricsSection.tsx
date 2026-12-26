// -- Component Imports --
import { SegmentedControl } from "../../common/SegmentedControl";
import { Switch } from "../../common/Switch/Switch";
import { SettingRow } from "../SettingRow";
import { WriteNote } from "../WriteNote";

// -- State Imports --
import {
  useLyricsFiles,
  useLyricsLineEnd,
  useLyricsTarget,
  useSetLyricsFiles,
  useSetLyricsLineEnd,
  useSetLyricsTarget,
} from "../../../state/preferences/store";
import type { LyricsLineEnd, LyricsTarget } from "../../../state/preferences/store";

// -- Utils Imports --
import { sectionAttr } from "../settingsSections";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { Segment } from "../../common/SegmentedControl";

// -- Style Imports --
import pageStyles from "../SettingsView.module.css";
import styles from "../musicFiles/MusicFilesSection.module.css";

/**
 * The Lyrics section: the opt-in that lets Plisto save lyrics, where they are saved with the warning that
 * goes with it, and how lyrics timing ends a line.
 */
export function LyricsSection() {
  const t = useT();
  const lyricsOn = useLyricsFiles();
  const setLyrics = useSetLyricsFiles();
  const target = useLyricsTarget();
  const setTarget = useSetLyricsTarget();
  const lineEnd = useLyricsLineEnd();
  const setLineEnd = useSetLyricsLineEnd();

  const targetSegments: Segment<LyricsTarget>[] = [
    { value: "sidecar", label: t((d) => d.fileWrites.settings.lyricsSidecar) },
    { value: "tags", label: t((d) => d.fileWrites.settings.lyricsTags) },
    { value: "both", label: t((d) => d.fileWrites.settings.lyricsBoth) },
  ];
  const lineEndSegments: Segment<LyricsLineEnd>[] = [
    { value: "key", label: t((d) => d.fileWrites.settings.lineEndKey) },
    { value: "hold", label: t((d) => d.fileWrites.settings.lineEndHold) },
  ];

  return (
    <section className={pageStyles.section} {...sectionAttr("lyrics")}>
      <h2 className={pageStyles.label}>{t((d) => d.fileWrites.settings.lyricsSection)}</h2>

      <SettingRow id="lyricsFiles" className={pageStyles.pref}>
        <div className={pageStyles.row}>
          <span className={pageStyles.rowLabel}>{t((d) => d.fileWrites.settings.lyricsLabel)}</span>
          <span className={pageStyles.control}>
            <Switch
              checked={lyricsOn}
              onChange={setLyrics}
              label={t((d) => d.fileWrites.settings.lyricsLabel)}
            />
          </span>
        </div>
        <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.lyricsHelper)}</p>
        {lyricsOn ? (
          <div className={styles.targetRow}>
            <span className={styles.targetLabel}>{t((d) => d.fileWrites.settings.lyricsTarget)}</span>
            <SegmentedControl
              segments={targetSegments}
              value={target}
              onChange={setTarget}
              label={t((d) => d.fileWrites.settings.lyricsTarget)}
            />
          </div>
        ) : null}
        <WriteNote
          text={
            target === "sidecar"
              ? t((d) => d.fileWrites.settings.lyricsNote)
              : t((d) => d.fileWrites.settings.lyricsNoteTags)
          }
        />
      </SettingRow>

      <SettingRow id="lyricsLineEnd" className={pageStyles.pref}>
        <div className={pageStyles.row}>
          <span className={pageStyles.rowLabel}>{t((d) => d.fileWrites.settings.lineEndLabel)}</span>
          <span className={pageStyles.control}>
            <SegmentedControl
              segments={lineEndSegments}
              value={lineEnd}
              onChange={setLineEnd}
              label={t((d) => d.fileWrites.settings.lineEndLabel)}
            />
          </span>
        </div>
        <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.lineEndHelper)}</p>
      </SettingRow>
    </section>
  );
}
