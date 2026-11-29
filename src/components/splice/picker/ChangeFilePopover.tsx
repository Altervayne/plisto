// -- Framework Imports --
import { useEffect, useRef, useState } from "react";

// -- Icon Imports --
import { FolderOpen } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../../common/Tooltip";
import { FilePicker } from "./FilePicker";

// -- State Imports --
import { useFileWritesRunning } from "../../../state/fileWrites/store";
import { useEditorRunning, usePendingSwitch } from "../../../state/trackEditor/editorGuard";
import { usePickerAsk } from "../../../state/trackEditor/pickerAsk";

// -- Utils Imports --
import { COMBOS, comboText } from "../../shortcuts/shortcutCatalog";

// -- Type Imports --
import type { ToolSession } from "../../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./ChangeFilePopover.module.css";

/**
 * The header's Change file button and the picker popover under it. A picker ask (Ctrl+O, Choose another
 * file) opens it with focus in the search field. While a write runs the button reads disabled and its
 * tooltip says why; an ask still opens the popover, whose notice says the same. Escape returns focus to
 * the button, as does Keep editing on the discard dialog a pick raised. A press outside closes it.
 */
export function ChangeFilePopover({ session }: { session: ToolSession }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  const running = useEditorRunning();
  const batch = useFileWritesRunning();
  const busy = running || batch != null;
  const pending = usePendingSwitch();
  const ask = usePickerAsk();
  const seenAsk = useRef(ask);
  // `leaving`: a pick just closed the popover. `asked`: the discard dialog that pick raised is up.
  const leaving = useRef(false);
  const asked = useRef(false);

  useEffect(() => {
    if (ask === seenAsk.current) return;
    seenAsk.current = ask;
    setOpen(true);
    fieldRef.current?.focus();
  }, [ask]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // A pick asks synchronously, so the render that closes the popover already sees the dialog it raised.
  useEffect(() => {
    if (pending && leaving.current) asked.current = true;
    else if (!pending && asked.current) {
      asked.current = false;
      buttonRef.current?.focus();
    }
    leaving.current = false;
  }, [open, pending]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const leave = () => {
    leaving.current = true;
    close();
  };

  return (
    <div ref={rootRef} className={styles.root}>
      <Tooltip label={busy ? t((d) => d.splice.picker.writeRunning) : ""} placement="bottom">
        <button
          ref={buttonRef}
          type="button"
          className={styles.button}
          aria-disabled={busy ? true : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-keyshortcuts="Control+O"
          onClick={() => {
            if (!busy) setOpen((was) => !was);
          }}
        >
          <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.splice.picker.changeFile)}
          <kbd className={styles.cap} aria-hidden="true">
            {comboText(COMBOS.openFile, t)}
          </kbd>
        </button>
      </Tooltip>
      {open ? <FilePicker mode="popover" session={session} fieldRef={fieldRef} onLeave={leave} onClose={close} /> : null}
    </div>
  );
}
