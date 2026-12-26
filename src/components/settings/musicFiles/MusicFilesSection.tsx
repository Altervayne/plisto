// -- Component Imports --
import { Switch } from "../../common/Switch/Switch";
import { SettingRow } from "../SettingRow";
import { StatLine } from "../StatLine";
import { WriteNote } from "../WriteNote";
import { useMusicFilesStatus } from "./useMusicFilesStatus";

// -- State Imports --
import {
  useSetStampFiles,
  useSetTrimReplace,
  useStampFiles,
  useTrimReplace,
} from "../../../state/preferences/store";
import { formatLabel, useTrimFormats } from "../../../state/fileWrites/formats";
import { openStampSheet } from "../../../state/fileWrites/store";

// -- Utils Imports --
import { joinParts } from "../coverLibraryModel";
import { lastWriteWhen } from "./lastWriteWhen";
import { sectionAttr } from "../settingsSections";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Style Imports --
import pageStyles from "../SettingsView.module.css";
import styles from "./MusicFilesSection.module.css";

/**
 * The Music files section: the opt-ins that let Plisto write tags and trims into the user's music files,
 * each with its warning always shown, and the lines that report on past writes. A status line whose read
 * failed is left out, so the section stays usable with the backend quiet. `onUndo` opens the undo of a batch; without it the last-write line reports and offers no Undo.
 */
export function MusicFilesSection({ onUndo }: { onUndo?: (batchId: number) => void }) {
  const t = useT();
  const locale = useLocale();
  const stampOn = useStampFiles();
  const setStamp = useSetStampFiles();
  const trimOn = useTrimReplace();
  const setTrim = useSetTrimReplace();
  const { last, differ } = useMusicFilesStatus(stampOn);
  const formats = joinParts(useTrimFormats().map(formatLabel), locale);

  const showLast = stampOn && last != null;
  const canUndo = showLast && last.kind === "stamp" && last.undoable && onUndo !== undefined;

  return (
    <section className={pageStyles.section} {...sectionAttr("musicFiles")}>
      <h2 className={pageStyles.label}>{t((d) => d.fileWrites.settings.section)}</h2>
      <p className={styles.lede}>{t((d) => d.fileWrites.settings.lede)}</p>

      <SettingRow id="stampFiles" className={pageStyles.pref}>
        <div className={pageStyles.row}>
          <span className={pageStyles.rowLabel}>{t((d) => d.fileWrites.settings.stampLabel)}</span>
          <span className={pageStyles.control}>
            <Switch
              checked={stampOn}
              onChange={setStamp}
              label={t((d) => d.fileWrites.settings.stampLabel)}
            />
          </span>
        </div>
        <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.stampHelper)}</p>
        <WriteNote text={t((d) => d.fileWrites.settings.stampNote)} />
        {stampOn && typeof differ === "number" ? (
          <StatLine
            action={differ > 0 ? t((d) => d.fileWrites.settings.review) : null}
            onAction={() => openStampSheet({ kind: "library" })}
          >
            {t((d) => d.fileWrites.settings.differLabel)} <b>{differ.toLocaleString(locale)}</b>
          </StatLine>
        ) : null}
        {stampOn && differ === undefined ? (
          <StatLine action={null} onAction={() => {}}>
            {t((d) => d.fileWrites.settings.differLabel)}{" "}
            {t((d) => d.fileWrites.settings.differChecking)}
          </StatLine>
        ) : null}
        {showLast ? (
          <StatLine
            action={canUndo ? t((d) => d.fileWrites.settings.undo) : null}
            onAction={() => onUndo?.(last.batchId)}
          >
            {t((d) => d.fileWrites.settings.lastWriteLabel)}{" "}
            {last.label ? (
              <>
                <b>{last.label}</b> -{" "}
              </>
            ) : null}
            {t((d) => d.fileWrites.files, { n: last.files })} -{" "}
            {lastWriteWhen(last.at, Date.now(), locale, {
              today: (time) => t((d) => d.fileWrites.settings.lastToday, { time }),
              yesterday: (time) => t((d) => d.fileWrites.settings.lastYesterday, { time }),
            })}
          </StatLine>
        ) : null}
      </SettingRow>
      <SettingRow id="trimReplace" className={pageStyles.pref}>
        <div className={pageStyles.row}>
          <span className={pageStyles.rowLabel}>{t((d) => d.fileWrites.settings.trimLabel)}</span>
          <span className={pageStyles.control}>
            <Switch
              checked={trimOn}
              onChange={setTrim}
              label={t((d) => d.fileWrites.settings.trimLabel)}
            />
          </span>
        </div>
        <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.trimHelper, { formats })}</p>
        <WriteNote text={t((d) => d.fileWrites.settings.trimNote)} />
      </SettingRow>
    </section>
  );
}
