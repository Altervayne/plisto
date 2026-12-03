// -- Framework Imports --
import { useState } from "react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";

// -- Unit Imports --
import { capName } from "./pinItems";
import { PIN_NAME_MAX } from "./PinRename";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinMenuPanel.module.css";

/**
 * The name step of New pinned box: a field capped at the box name length, Enter or Create hands the
 * trimmed name up, Cancel steps back. An empty name cannot be created.
 */
export function NewPinPrompt({
  busy,
  onCreate,
  onCancel,
}: {
  busy: boolean;
  onCreate: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const ready = name.trim() !== "" && !busy;
  const submit = () => {
    if (ready) onCreate(name.trim());
  };

  return (
    <div className={styles.prompt}>
      <div className={styles.head}>{t((d) => d.home.pinned.newTitle)}</div>
      <input
        type="text"
        className={styles.field}
        value={name}
        autoFocus
        placeholder={t((d) => d.home.pinned.namePlaceholder)}
        aria-label={t((d) => d.home.pinned.nameField)}
        onChange={(event) => setName(capName(event.target.value, PIN_NAME_MAX))}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
        }}
      />
      <div className={styles.buttons}>
        <QuietButton onClick={onCancel}>{t((d) => d.common.cancel)}</QuietButton>
        <PrimaryButton disabled={!ready} onClick={submit}>
          {t((d) => d.home.pinned.menuCreate)}
        </PrimaryButton>
      </div>
    </div>
  );
}
