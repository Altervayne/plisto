// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { QuietButton } from "../common/QuietButton";

// -- Style Imports --
import styles from "./musicFiles/MusicFilesSection.module.css";

/** One status line with a quiet action trailing it. */
export function StatLine({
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
