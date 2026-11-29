// -- Framework Imports --
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Kbd } from "./Kbd";

// -- Type Imports --
import type { WordStatus } from "./useWordSession";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./TimingKeys.module.css";

/**
 * The Words pass keys and what each does, after the pass switch, and under them the status line that says
 * what each key did: stamped, refused, stepped back, ended or kept, read politely by assistive tech. After
 * the first key the hints fold to one line, so a short window keeps the word strip in view; "All keys"
 * unfolds them.
 */
export function WordKeys({ lead, status }: { lead: ReactNode; status: WordStatus | null }) {
  const t = useT();
  const [folded, setFolded] = useState(false);
  const used = status != null;
  useEffect(() => {
    if (used) setFolded(true);
  }, [used]);
  const e = t((d) => d.lyricsEditor.keyEnter);
  const shift = t((d) => d.lyricsEditor.keyShift);
  const alt = t((d) => d.lyricsEditor.keyAlt);
  const ctrl = t((d) => d.lyricsEditor.keyCtrl);
  const tab = t((d) => d.lyricsEditor.keyTab);
  return (
    <>
      <div className={folded ? `${styles.keys} ${styles.folded}` : styles.keys}>
        {lead}
        {used ? (
          <span className={styles.fold}>
            <QuietButton aria-expanded={!folded} onClick={() => setFolded(!folded)}>
              {folded ? t((d) => d.lyricsEditor.keysAll) : t((d) => d.lyricsEditor.keysFewer)}
            </QuietButton>
          </span>
        ) : null}
        <span>
          <Kbd>{e}</Kbd>
          {t((d) => d.lyricsEditor.keyWordStamp)}
        </span>
        <span>
          <Kbd>{`${shift}+${e}`}</Kbd>
          {t((d) => d.lyricsEditor.keyWordEnd)}
        </span>
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keyBackspace)}</Kbd>
          {t((d) => d.lyricsEditor.keyWordBack)}
        </span>
        <span>
          <Kbd>{tab}</Kbd> <Kbd>{`${shift}+${tab}`}</Kbd>
          {t((d) => d.lyricsEditor.keyWordWalk)}
        </span>
        <span>
          <Kbd>{`${alt}+${t((d) => d.lyricsEditor.keyLeft)}`}</Kbd>{" "}
          <Kbd>{`${alt}+${t((d) => d.lyricsEditor.keyRight)}`}</Kbd>
          {t((d) => d.lyricsEditor.keyWordNudge)}
        </span>
        <span>
          <Kbd>{`${ctrl}+${e}`}</Kbd>
          {t((d) => d.lyricsEditor.keyWordKeep)}
        </span>
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keyUp)}</Kbd> <Kbd>{t((d) => d.lyricsEditor.keyDown)}</Kbd>
          {t((d) => d.lyricsEditor.keyWordLines)}
        </span>
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keySpace)}</Kbd>
          {t((d) => d.lyricsEditor.keyWordLoop)}
        </span>
        <span>
          <Kbd>P</Kbd>
          {t((d) => d.lyricsEditor.keyWordPreview)}
        </span>
      </div>
      <div className={styles.status} role="status" aria-live="polite">
        {status ? <span key={status.seq}>{status.text}</span> : null}
      </div>
    </>
  );
}
