// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { Kbd } from "./Kbd";

// -- Type Imports --
import type { LyricsLineEnd } from "../../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./TimingKeys.module.css";

/**
 * The timing keys and what each does, over the list, after `lead` (the pass switch). Enter's hint names
 * the line-end gesture in use.
 */
export function TimingKeys({ lead, lineEnd }: { lead?: ReactNode; lineEnd: LyricsLineEnd }) {
  const t = useT();
  const e = t((d) => d.lyricsEditor.keyEnter);
  const alt = t((d) => d.lyricsEditor.keyAlt);
  const shift = t((d) => d.lyricsEditor.keyShift);
  const up = t((d) => d.lyricsEditor.keyUp);
  const down = t((d) => d.lyricsEditor.keyDown);
  return (
    <div className={styles.keys}>
      {lead}
      <span>
        <Kbd>{e}</Kbd>
        {lineEnd === "hold" ? t((d) => d.lyricsEditor.keyStampHold) : t((d) => d.lyricsEditor.keyStamp)}
      </span>
      <span>
        <Kbd>{`${shift}+${e}`}</Kbd>
        {t((d) => d.lyricsEditor.keyEnd)}
      </span>
      <span>
        <Kbd>{t((d) => d.lyricsEditor.keyDelete)}</Kbd>
        {t((d) => d.lyricsEditor.keyClearEnd)}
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
        <Kbd>{`${alt}+${up}`}</Kbd> <Kbd>{`${alt}+${down}`}</Kbd>
        {t((d) => d.lyricsEditor.keyNudge)}
      </span>
      <span>
        <Kbd>{`${alt}+${shift}+${up}`}</Kbd> <Kbd>{`${alt}+${shift}+${down}`}</Kbd>
        {t((d) => d.lyricsEditor.keyNudgeEnd)}
      </span>
      <span>
        <Kbd>{t((d) => d.lyricsEditor.keyLeft)}</Kbd> <Kbd>{t((d) => d.lyricsEditor.keyRight)}</Kbd>
        {t((d) => d.lyricsEditor.keySeek)}
      </span>
    </div>
  );
}
