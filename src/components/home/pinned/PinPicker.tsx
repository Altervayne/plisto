// -- Framework Imports --
import { useCallback, useEffect, useRef } from "react";

// -- Component Imports --
import { PinMenuPanel } from "./PinMenuPanel";

// -- Type Imports --
import type { PinPick } from "../../../state/pins/pinPicks";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinMenuPanel.module.css";

/**
 * The pinned-box panel as a floating card above a selection bar, for the bars that have a button where a
 * menu has a row. A transparent backdrop catches the dismissing click; choosing a box closes it. Escape
 * closes it too, is taken before the selection behind it can see it, and focus returns to the opener.
 */
export function PinPicker({ picks, title, onClose }: { picks: PinPick[]; title: string; onClose: () => void }) {
  const t = useT();
  const opener = useRef<Element | null>(document.activeElement);

  const close = useCallback(() => {
    onClose();
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
  }, [onClose]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  return (
    <>
      <div className={styles.backdrop} onClick={close} aria-hidden="true" />
      <div className={styles.popover} role="dialog" aria-label={t((d) => d.home.pinned.submenuTitle)}>
        <PinMenuPanel picks={picks} title={title} close={close} />
      </div>
    </>
  );
}
