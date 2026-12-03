// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Unit Imports --
import { capName } from "./pinItems";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinRename.module.css";

/** The longest a box name may be. */
export const PIN_NAME_MAX = 40;

/**
 * The label turned into a text field: an accent underline, the text selected on open. Enter saves,
 * Escape cancels, and leaving the field saves like Enter. An empty or unchanged name cancels instead.
 */
export function PinRename({
  label,
  onCommit,
  onCancel,
  className,
}: {
  label: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
  className?: string;
}) {
  const t = useT();
  const [value, setValue] = useState(label);
  const ref = useRef<HTMLInputElement | null>(null);
  // Enter and Escape end the edit themselves; the blur they cause must not end it twice.
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const name = value.trim();
    if (save && name !== "" && name !== label) onCommit(name);
    else onCancel();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === "Enter") finish(true);
    else if (event.key === "Escape") finish(false);
  };

  return (
    <input
      ref={ref}
      className={`${styles.field} ${className ?? ""}`}
      value={value}
      aria-label={t((d) => d.home.pinned.nameField)}
      onChange={(event) => setValue(capName(event.target.value, PIN_NAME_MAX))}
      onKeyDown={onKeyDown}
      onBlur={() => finish(true)}
    />
  );
}
