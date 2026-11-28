// -- Framework Imports --
import { useMemo } from "react";

// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";

// -- Type Imports --
import type { LyricsDoc } from "../../../types";

// -- Style Imports --
import styles from "./LyricsPlain.module.css";

/** The lyric text of a document in stanzas: blank lines split them, tag lines are left out. */
function plainStanzas(doc: LyricsDoc): string[][] {
  const stanzas: string[][] = [];
  let current: string[] = [];
  for (const line of doc.lines) {
    if (line.tag) continue;
    if (line.text.trim() === "") {
      if (current.length > 0) stanzas.push(current);
      current = [];
    } else {
      current.push(line.text);
    }
  }
  if (current.length > 0) stanzas.push(current);
  return stanzas;
}

/** Untimed lyrics as static text at full ink: nothing follows playback. */
export function LyricsPlain({ doc }: { doc: LyricsDoc }) {
  const stanzas = useMemo(() => plainStanzas(doc), [doc]);
  return (
    <ScrollArea className={styles.scroll} edgeFade>
      <div className={styles.plain}>
        {stanzas.map((stanza, i) => (
          <p key={i} className={styles.stanza}>
            {stanza.map((text, k) => (
              <span key={k} className={styles.line} dir="auto">
                {text}
              </span>
            ))}
          </p>
        ))}
      </div>
    </ScrollArea>
  );
}
