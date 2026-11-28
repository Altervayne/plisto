// -- Icon Imports --
import { ArrowDown } from "lucide-react";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./BackToLine.module.css";

/** The pill that resumes following playback after a manual scroll or focus paused it. */
export function BackToLine({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" className={styles.pill} onClick={onClick}>
      <ArrowDown size={14} strokeWidth={1.8} aria-hidden="true" />
      {t((d) => d.player.lyrics.backToLine)}
    </button>
  );
}
