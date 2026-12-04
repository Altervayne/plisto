// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { Kbd } from "./Kbd";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./TimingKeys.module.css";

/** The timing keys and what each does, over the list, after `lead` (the pass switch). */
export function TimingKeys({ lead }: { lead?: ReactNode }) {
  const t = useT();
  const e = t((d) => d.lyricsEditor.keyEnter);
  const alt = t((d) => d.lyricsEditor.keyAlt);
  return (
    <div className={styles.keys}>
      {lead}
      <span>
        <Kbd>{e}</Kbd>
        {t((d) => d.lyricsEditor.keyStamp)}
      </span>
      <span>
        <Kbd>{`${t((d) => d.lyricsEditor.keyShift)}+${e}`}</Kbd>
        {t((d) => d.lyricsEditor.keyGap)}
      </span>
      <span>
        <Kbd>{t((d) => d.lyricsEditor.keyBackspace)}</Kbd>
        {t((d) => d.lyricsEditor.keyBack)}
      </span>
      <span>
        <Kbd>{t((d) => d.lyricsEditor.keySpace)}</Kbd>
        {t((d) => d.lyricsEditor.keyPlay)}
      </span>
      <span>
        <Kbd>{`${alt}+${t((d) => d.lyricsEditor.keyUp)}`}</Kbd> <Kbd>{`${alt}+${t((d) => d.lyricsEditor.keyDown)}`}</Kbd>
        {t((d) => d.lyricsEditor.keyNudge)}
      </span>
      <span>
        <Kbd>{t((d) => d.lyricsEditor.keyLeft)}</Kbd> <Kbd>{t((d) => d.lyricsEditor.keyRight)}</Kbd>
        {t((d) => d.lyricsEditor.keySeek)}
      </span>
    </div>
  );
}
