// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- Component Imports --
import { CenteredStage } from "../common/CenteredStage";
import { FilePicker } from "./picker/FilePicker";

// -- State Imports --
import { usePickerAsk } from "../../state/trackEditor/pickerAsk";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./EditorIdle.module.css";

/**
 * The Track Editor with no file open: its title, what it is for, and the file picker set on the stage.
 * A picker ask (Ctrl+O) puts focus in the picker's search field.
 */
export function EditorIdle() {
  const t = useT();
  const fieldRef = useRef<HTMLInputElement | null>(null);
  const ask = usePickerAsk();
  const seenAsk = useRef(ask);

  useEffect(() => {
    if (ask === seenAsk.current) return;
    seenAsk.current = ask;
    fieldRef.current?.focus();
  }, [ask]);

  return (
    <CenteredStage>
      <div className={styles.body}>
        <h1 className={styles.title}>{t((d) => d.splice.editorTitle)}</h1>
        <p className={styles.line}>{t((d) => d.splice.picker.intro)}</p>
        <FilePicker mode="inline" session={null} fieldRef={fieldRef} onLeave={() => {}} />
      </div>
    </CenteredStage>
  );
}
