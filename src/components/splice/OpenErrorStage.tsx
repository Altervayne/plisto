// -- Component Imports --
import { CenteredStage } from "../common/CenteredStage";
import { PrimaryButton } from "../common/PrimaryButton";
import { QuietButton } from "../common/QuietButton";

// -- Icon Imports --
import { FolderOpen } from "lucide-react";

// -- Type Imports --
import type { OpenFailure } from "./openFailure";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./OpenErrorStage.module.css";

/**
 * The stage after a failed first read: what went wrong in one title and line, then Choose another file
 * (which asks the picker) and Back. The cause picks the words; the actions are the same for all three.
 */
export function OpenErrorStage({
  failure,
  name,
  onChoose,
  onBack,
}: {
  failure: OpenFailure;
  name: string;
  onChoose: () => void;
  onBack: () => void;
}) {
  const t = useT();
  let title: string;
  let line: string;
  if (failure.kind === "offline") {
    title = t((d) => d.splice.openFail.offlineTitle);
    line = t((d) => d.splice.openFail.offlineLine, { name, folder: failure.folder });
  } else if (failure.kind === "gone") {
    title = t((d) => d.splice.openFail.goneTitle);
    line = t((d) => d.splice.openFail.goneLine, { name });
  } else {
    title = t((d) => d.splice.openFail.unreadableTitle);
    line = t((d) => d.splice.openFail.unreadableLine, { name });
  }
  return (
    <CenteredStage>
      <div className={styles.centered}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.line}>{line}</p>
        <div className={styles.actions}>
          <PrimaryButton onClick={onChoose} autoFocus>
            <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />
            {t((d) => d.splice.openFail.chooseAnother)}
          </PrimaryButton>
          <QuietButton onClick={onBack}>{t((d) => d.splice.openFail.back)}</QuietButton>
        </div>
      </div>
    </CenteredStage>
  );
}
