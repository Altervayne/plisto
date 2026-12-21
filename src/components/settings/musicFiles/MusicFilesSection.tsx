// -- Framework Imports --
import type { ReactNode } from "react";

// -- Library Imports --
import { TriangleAlert } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { SegmentedControl } from "../../common/SegmentedControl";
import { Switch } from "../../common/Switch/Switch";
import { SettingRow } from "../SettingRow";
import { useMusicFilesStatus } from "./useMusicFilesStatus";

// -- State Imports --
import {
  TRIM_BACKUP_DAYS,
  useLyricsFiles,
  useLyricsLineEnd,
  useLyricsTarget,
  useSetLyricsFiles,
  useSetLyricsLineEnd,
  useSetLyricsTarget,
  useSetStampFiles,
  useSetTrimBackupDays,
  useSetTrimReplace,
  useStampFiles,
  useTrimBackupDays,
  useTrimReplace,
} from "../../../state/preferences/store";
import { formatLabel, useTrimFormats } from "../../../state/fileWrites/formats";
import { openKeptBackups, openStampSheet } from "../../../state/fileWrites/store";
import type { LyricsLineEnd, LyricsTarget, TrimBackupDays } from "../../../state/preferences/store";

// -- Utils Imports --
import { formatBytes } from "../../../lib/format";
import { summarizeKept } from "../../../lib/keptBackups";
import { joinParts } from "../coverLibraryModel";
import { lastWriteWhen } from "./lastWriteWhen";
import { sectionAttr } from "../settingsSections";
import { STAMP_ENABLED } from "../../../lib/features";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Type Imports --
import type { Segment } from "../../common/SegmentedControl";

// -- Style Imports --
import pageStyles from "../SettingsView.module.css";
import styles from "./MusicFilesSection.module.css";

/** The warning under a switch: always on screen, never behind a confirm. */
function Note({ text }: { text: string }) {
  return (
    <div className={styles.note}>
      <TriangleAlert className={styles.noteIcon} size={15} strokeWidth={1.8} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

/** One status line with a quiet action trailing it. */
function StatLine({
  children,
  action,
  onAction,
}: {
  children: ReactNode;
  action: string | null;
  onAction: () => void;
}) {
  return (
    <div className={styles.stat}>
      <span>{children}</span>
      {action !== null ? (
        <span className={styles.statAct}>
          <QuietButton onClick={onAction}>{action}</QuietButton>
        </span>
      ) : null}
    </div>
  );
}

/**
 * The Music files section: the opt-ins that let Plisto write into the user's music folders, each with
 * its warning always shown, the backup limit, how lyrics timing ends a line, and the lines that report on
 * past writes. A status line whose read failed is left out, so the section stays usable with the backend
 * quiet. `onUndo` opens the undo of a batch; without it the last-write line reports and offers no Undo.
 */
export function MusicFilesSection({ onUndo }: { onUndo?: (batchId: number) => void }) {
  const t = useT();
  const locale = useLocale();
  const stampOn = useStampFiles();
  const setStamp = useSetStampFiles();
  const trimOn = useTrimReplace();
  const setTrim = useSetTrimReplace();
  const days = useTrimBackupDays();
  const setDays = useSetTrimBackupDays();
  const lyricsOn = useLyricsFiles();
  const setLyrics = useSetLyricsFiles();
  const target = useLyricsTarget();
  const setTarget = useSetLyricsTarget();
  const lineEnd = useLyricsLineEnd();
  const setLineEnd = useSetLyricsLineEnd();
  // The keep limit and the kept list serve both writers: a trim keeps its original, a stamp keeps each file.
  const keepOn = trimOn || (STAMP_ENABLED && stampOn);
  const { last, differ, kept } = useMusicFilesStatus(stampOn, keepOn);
  const formats = joinParts(useTrimFormats().map(formatLabel), locale);

  const keepLabels: Record<TrimBackupDays, string> = {
    "7": t((d) => d.fileWrites.settings.keep7),
    "30": t((d) => d.fileWrites.settings.keep30),
    never: t((d) => d.fileWrites.settings.keepNever),
  };
  const keepSegments: Segment<TrimBackupDays>[] = TRIM_BACKUP_DAYS.map((value) => ({
    value,
    label: keepLabels[value],
  }));
  const targetSegments: Segment<LyricsTarget>[] = [
    { value: "sidecar", label: t((d) => d.fileWrites.settings.lyricsSidecar) },
    { value: "tags", label: t((d) => d.fileWrites.settings.lyricsTags) },
    { value: "both", label: t((d) => d.fileWrites.settings.lyricsBoth) },
  ];
  const lineEndSegments: Segment<LyricsLineEnd>[] = [
    { value: "key", label: t((d) => d.fileWrites.settings.lineEndKey) },
    { value: "hold", label: t((d) => d.fileWrites.settings.lineEndHold) },
  ];

  const showLast = stampOn && last != null;
  const canUndo = showLast && last.kind === "stamp" && last.undoable && onUndo !== undefined;
  const keptSummary = summarizeKept(kept ?? []);

  return (
    <section className={pageStyles.section} {...sectionAttr("musicFiles")}>
      <h2 className={pageStyles.label}>{t((d) => d.fileWrites.settings.section)}</h2>
      <p className={styles.lede}>{t((d) => d.fileWrites.settings.lede)}</p>

      {STAMP_ENABLED ? (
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
          <Note text={t((d) => d.fileWrites.settings.stampNote)} />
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
      ) : null}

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
        <Note text={t((d) => d.fileWrites.settings.trimNote)} />
        {keepOn ? (
          <>
            <div className={styles.keep}>
              <div className={styles.keepRow}>
                <span className={styles.keepLabel}>{t((d) => d.fileWrites.settings.keepLabel)}</span>
                <SegmentedControl
                  segments={keepSegments}
                  value={days}
                  onChange={setDays}
                  label={t((d) => d.fileWrites.settings.keepLabel)}
                />
              </div>
              <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.keepHelper)}</p>
              {kept !== null && kept !== undefined ? (
                <StatLine action={t((d) => d.fileWrites.settings.manage)} onAction={openKeptBackups}>
                  {t((d) => d.fileWrites.settings.keptLabel)}{" "}
                  <b>
                    {keptSummary.count === 0
                      ? t((d) => d.fileWrites.settings.keptNone)
                      : t((d) => d.fileWrites.settings.keptLine, {
                          n: keptSummary.count,
                          size: formatBytes(keptSummary.bytes),
                        })}
                  </b>
                </StatLine>
              ) : null}
            </div>
          </>
        ) : null}
      </SettingRow>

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
        <Note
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
