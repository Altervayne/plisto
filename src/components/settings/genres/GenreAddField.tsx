// -- Framework Imports --
import { useState } from "react";
import type { KeyboardEvent } from "react";

// -- Component Imports --
import { SettingRow } from "../SettingRow";
import { Tooltip } from "../../common/Tooltip";

// -- Hook Imports --
import { useWriteGate } from "../../organize/useWriteGate";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./GenresSection.module.css";

/** The plain field that adds a genre to a library too small to search. Enter adds. */
export function GenreAddField({ onAdd }: { onAdd: (name: string) => void }) {
  const gate = useWriteGate("albums");
  const t = useT();
  const [name, setName] = useState("");

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || name.trim() === "") return;
    onAdd(name.trim());
    setName("");
  };

  return (
    <SettingRow id="addGenre">
      <Tooltip label={gate.tip}>
        <input
          type="text"
          className={styles.add}
          value={name}
          placeholder={t((d) => d.settings.addGenre)}
          aria-label={t((d) => d.settings.addGenre)}
          disabled={gate.blocked}
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </Tooltip>
    </SettingRow>
  );
}
