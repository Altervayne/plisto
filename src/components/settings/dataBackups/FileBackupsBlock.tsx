// -- Component Imports --
import { SegmentedControl } from "../../common/SegmentedControl";
import { SettingRow } from "../SettingRow";
import { StatLine } from "../StatLine";

// -- Hook Imports --
import { useKeptBackupsStatus } from "./useKeptBackupsStatus";

// -- State Imports --
import { TRIM_BACKUP_DAYS, useSetTrimBackupDays, useTrimBackupDays } from "../../../state/preferences/store";
import { openKeptBackups } from "../../../state/fileWrites/store";
import type { TrimBackupDays } from "../../../state/preferences/store";

// -- Utils Imports --
import { formatBytes } from "../../../lib/format";
import { summarizeKept } from "../../../lib/keptBackups";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { Segment } from "../../common/SegmentedControl";

// -- Style Imports --
import pageStyles from "../SettingsView.module.css";

/**
 * The File backups block: how long the originals kept by tag writes and trims stay, and what is kept now.
 * Always on show, since copies outlive the switches that made them.
 */
export function FileBackupsBlock() {
  const t = useT();
  const days = useTrimBackupDays();
  const setDays = useSetTrimBackupDays();
  const kept = useKeptBackupsStatus();

  const keepLabels: Record<TrimBackupDays, string> = {
    "7": t((d) => d.fileWrites.settings.keep7),
    "30": t((d) => d.fileWrites.settings.keep30),
    never: t((d) => d.fileWrites.settings.keepNever),
  };
  const keepSegments: Segment<TrimBackupDays>[] = TRIM_BACKUP_DAYS.map((value) => ({
    value,
    label: keepLabels[value],
  }));
  const summary = summarizeKept(kept ?? []);

  return (
    <>
      <h3 className={pageStyles.label}>{t((d) => d.fileWrites.settings.backupsTitle)}</h3>
      <SettingRow id="fileBackups" className={pageStyles.pref}>
        <div className={pageStyles.row}>
          <span className={pageStyles.rowLabel}>{t((d) => d.fileWrites.settings.keepLabel)}</span>
          <span className={pageStyles.control}>
            <SegmentedControl
              segments={keepSegments}
              value={days}
              onChange={setDays}
              label={t((d) => d.fileWrites.settings.keepLabel)}
            />
          </span>
        </div>
        <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.keepHelper)}</p>
        {kept?.length === 0 ? (
          <p className={pageStyles.helper}>{t((d) => d.fileWrites.settings.keptEmpty)}</p>
        ) : kept ? (
          <StatLine action={t((d) => d.fileWrites.settings.manage)} onAction={openKeptBackups}>
            {t((d) => d.fileWrites.settings.keptLabel)}{" "}
            <b>
              {summary.count === 0
                ? t((d) => d.fileWrites.settings.keptNone)
                : t((d) => d.fileWrites.settings.keptLine, {
                    n: summary.count,
                    size: formatBytes(summary.bytes),
                  })}
            </b>
          </StatLine>
        ) : null}
      </SettingRow>
    </>
  );
}
