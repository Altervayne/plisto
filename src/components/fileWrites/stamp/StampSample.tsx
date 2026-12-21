// -- Icon Imports --
import { Check, Info } from "lucide-react";

// -- Component Imports --
import { StampBanner } from "../StampRows";

// -- Utils Imports --
import { FIELD_ORDER } from "../../../lib/stampShape";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { StampFilePlan } from "../../../types";

// -- Style Imports --
import styles from "./StampSample.module.css";

/**
 * The sample step of a library-wide write: the one file written first, with its changes as before and
 * after, or as what it holds once written. A file whose tag version holds one genre says its genres stay.
 */
export function StampSample({ plan, written }: { plan: StampFilePlan; written: boolean }) {
  const t = useT();
  const changes = [...plan.changes].sort((a, b) => FIELD_ORDER.indexOf(a.field) - FIELD_ORDER.indexOf(b.field));
  return (
    <div className={styles.stack}>
      {written ? (
        <StampBanner icon={<Check size={16} strokeWidth={1.8} aria-hidden="true" />}>
          <b>{t((d) => d.fileWrites.run.wrote, { n: 1 })}</b> {t((d) => d.fileWrites.stamp.sampleReread)}
        </StampBanner>
      ) : (
        <div className={styles.label}>{t((d) => d.fileWrites.stamp.sampleTitle)}</div>
      )}
      <div className={styles.file}>
        <span className={styles.title}>{plan.title}</span>
        <span className={styles.path}>{plan.relPath}</span>
      </div>
      <div className={styles.diff}>
        {changes.map((change) => (
          <SampleRow key={change.field} change={change} written={written} />
        ))}
      </div>
      {plan.genresKept ? (
        <StampBanner icon={<Info size={16} strokeWidth={1.8} aria-hidden="true" />}>
          <b>{t((d) => d.fileWrites.stamp.genresKept)}</b> - {t((d) => d.fileWrites.stamp.genresKeptHint)}
        </StampBanner>
      ) : null}
    </div>
  );
}

/** One field of the sample: from and to before the write, the value alone after it. */
function SampleRow({ change, written }: { change: StampFilePlan["changes"][number]; written: boolean }) {
  const t = useT();
  return (
    <>
      <span className={styles.field}>{t((d) => d.fileWrites.field[change.field])}</span>
      {written ? (
        <span className={styles.after}>{change.to}</span>
      ) : (
        <>
          <span className={`${styles.from} ${change.from ? "" : styles.empty}`}>
            {change.from ? change.from : t((d) => d.fileWrites.empty)}
          </span>
          <span className={styles.arrow}>-&gt;</span>
          <span className={styles.to}>{change.to}</span>
        </>
      )}
    </>
  );
}
