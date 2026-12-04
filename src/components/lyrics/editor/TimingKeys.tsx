// -- Framework Imports --
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Kbd } from "./Kbd";

// -- Type Imports --
import type { LyricsLineEnd } from "../../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./TimingKeys.module.css";

/** `text` split around its last `was` time, so the old time can be struck; one part when it is absent. */
export function splitWas(text: string, was: string | null): { before: string; was: string; after: string } | null {
  const at = was ? text.lastIndexOf(was) : -1;
  if (!was || at < 0) return null;
  return { before: text.slice(0, at), was, after: text.slice(at + was.length) };
}

/**
 * The timing keys and what each does, over the list, after `lead` (the pass switch), and under them the
 * status line saying what the last key did. Enter's hint names the line-end gesture in use. After the first
 * key the hints fold to one line, so a short window keeps the list in view; "All keys" unfolds them. The
 * status line is for the eye only: the same text is read by the editor's live region, so it stays hidden
 * from assistive tech here. `was` is the old time of a restamp, struck through inside the status.
 */
export function TimingKeys({
  lead,
  lineEnd,
  status,
  was,
}: {
  lead?: ReactNode;
  lineEnd: LyricsLineEnd;
  status: { text: string; seq: number } | null;
  was: string | null;
}) {
  const t = useT();
  const [folded, setFolded] = useState(false);
  const used = status != null;
  useEffect(() => {
    if (used) setFolded(true);
  }, [used]);
  const e = t((d) => d.lyricsEditor.keyEnter);
  const alt = t((d) => d.lyricsEditor.keyAlt);
  const shift = t((d) => d.lyricsEditor.keyShift);
  const up = t((d) => d.lyricsEditor.keyUp);
  const down = t((d) => d.lyricsEditor.keyDown);
  const parts = status ? splitWas(status.text, was) : null;
  return (
    <>
      <div className={folded ? `${styles.keys} ${styles.folded}` : styles.keys}>
        {lead}
        {used ? (
          <span className={styles.fold}>
            <QuietButton
              tabIndex={-1}
              aria-expanded={!folded}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => setFolded(!folded)}
            >
              {folded ? t((d) => d.lyricsEditor.keysAll) : t((d) => d.lyricsEditor.keysFewer)}
            </QuietButton>
          </span>
        ) : null}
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
      <div className={styles.status} aria-hidden="true">
        {status ? (
          <span key={status.seq}>
            {parts ? (
              <>
                {parts.before}
                <s className={styles.was}>{parts.was}</s>
                {parts.after}
              </>
            ) : (
              status.text
            )}
          </span>
        ) : null}
      </div>
    </>
  );
}
