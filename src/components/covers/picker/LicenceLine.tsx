// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- Library Imports --
import { resolveResource } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";

// -- Icon Imports --
import { ExternalLink } from "lucide-react";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LicenceLine.module.css";

/** The licence text that ships beside the app. */
const LICENCE_FILE = "COVERS-LICENSE.txt";

/** Opens the shipped licence file in the system viewer. A missing file or a missing shell is a no-op. */
async function openLicenceFile(): Promise<void> {
  try {
    await openPath(await resolveResource(LICENCE_FILE));
  } catch {
    // Nothing to show: the file is not shipped in this build, or there is no desktop shell.
  }
}

/**
 * The one-line licence note at the picker's foot, with a Details popover holding the short version and a
 * link to the full text. The popover's open state lives with the picker so Escape closes it first.
 */
export function LicenceLine({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const t = useT();
  const root = useRef<HTMLSpanElement>(null);

  // A press anywhere outside the line and its popover closes the popover.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) onClose();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, onClose]);

  return (
    <span className={styles.line} ref={root}>
      {t((d) => d.coverLibrary.licence.line)}{" "}
      <button type="button" tabIndex={-1} className={styles.details} aria-expanded={open} onClick={onToggle}>
        {t((d) => d.coverLibrary.licence.details)}
      </button>
      {open ? (
        <div className={styles.pop} role="note">
          <button type="button" tabIndex={-1} className={styles.title} onClick={() => void openLicenceFile()}>
            {t((d) => d.coverLibrary.licence.title)}
            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <p>{t((d) => d.coverLibrary.licence.p1)}</p>
          <p>{t((d) => d.coverLibrary.licence.p2)}</p>
        </div>
      ) : null}
    </span>
  );
}
