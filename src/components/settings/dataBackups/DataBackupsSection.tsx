// -- Component Imports --
import { FileBackupsBlock } from "./FileBackupsBlock";
import { RestorePointsSection } from "../restorePoints/RestorePointsSection";

// -- Utils Imports --
import { sectionAttr } from "../settingsSections";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import pageStyles from "../SettingsView.module.css";

/** The Data backups section: the copies of music files, then the saved points of the library. */
export function DataBackupsSection() {
  const t = useT();
  return (
    <section className={pageStyles.section} {...sectionAttr("dataBackups")}>
      <h2 className={pageStyles.label}>{t((d) => d.restorePoints.category)}</h2>
      <FileBackupsBlock />
      <RestorePointsSection />
    </section>
  );
}
