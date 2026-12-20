// -- Icon Imports --
import { Moon } from "lucide-react";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./WindDown.module.css";

/** The "Rest after this" line under the last row of the run. */
export function RestMarker() {
  const t = useT();
  return (
    <div className={styles.marker}>
      <Moon size={13} strokeWidth={1.8} aria-hidden="true" />
      {t((d) => d.comfort.windDown.restAfter)}
    </div>
  );
}
