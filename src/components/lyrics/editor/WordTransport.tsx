// -- Framework Imports --
import { useRef } from "react";

// -- Icon Imports --
import { Pause, Play, Square } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";

// -- Hook Imports --
import { usePlayFrame } from "./usePlayFrame";

// -- Utils Imports --
import { stampLabel } from "../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { LyricsTransport } from "./useLyricsTransport";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsTransport.module.css";

const ICON = { size: 15, strokeWidth: 1.8, "aria-hidden": true } as const;

/**
 * The Words pass transport: "Loop the line", then Pause on the main player or Stop on a preview as the
 * Lines pass names them, and the play head to the hundredth, as the stamps show it. The button keeps its
 * own Enter and Space, so it never stamps.
 */
export function WordTransport({ transport, onToggle }: { transport: LyricsTransport; onToggle: () => void }) {
  const t = useT();
  const headRef = useRef<HTMLSpanElement | null>(null);
  const { sounding, source } = transport;
  let icon = <Play {...ICON} />;
  let label = t((d) => d.lyricsEditor.loopLine);
  if (sounding && source === "main") {
    icon = <Pause {...ICON} />;
    label = t((d) => d.lyricsEditor.pause);
  } else if (sounding) {
    icon = <Square {...ICON} />;
    label = t((d) => d.lyricsEditor.stop);
  }

  usePlayFrame(sounding, transport.positionMs, (pos) => {
    if (headRef.current) headRef.current.textContent = stampLabel(pos);
  });

  return (
    <span className={styles.transport}>
      <QuietButton data-sounding={sounding ? "" : undefined} onClick={onToggle}>
        {icon}
        <span>{label}</span>
      </QuietButton>
      <span ref={headRef} className={`${styles.elapsed} tabular`} />
    </span>
  );
}
