// -- Framework Imports --
import { useRef } from "react";

// -- Icon Imports --
import { Pause, Play, Square } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { SeekBar } from "../../player/SeekBar";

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
 * Lines pass names them, the play head to the hundredth, as the stamps show it, and the seek bar over the
 * whole song with the looped line's span shaded. The button and the bar keep their own keys, so they never
 * stamp. `onPointerSeek` runs once a pointer press on the button or the bar ends, so the list takes focus back.
 */
export function WordTransport({
  transport,
  loop,
  onToggle,
  onPointerSeek,
}: {
  transport: LyricsTransport;
  /** The looped line's span, in play time ms. */
  loop: { fromMs: number; toMs: number } | null;
  onToggle: () => void;
  onPointerSeek: () => void;
}) {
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
    <span className={styles.transport} onPointerUp={onPointerSeek}>
      {/* A click never focuses the button, and the pointer-up hands focus to the list; Tab still reaches it. */}
      <QuietButton
        data-sounding={sounding ? "" : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggle}
      >
        {icon}
        <span>{label}</span>
      </QuietButton>
      <span ref={headRef} className={`${styles.elapsed} tabular`} />
      <span className={styles.seek}>
        <SeekBar
          position={transport.shownSecs}
          duration={transport.durationSecs}
          onSeek={(secs) => transport.seekTo(secs * 1000)}
          mark={loop ? { from: loop.fromMs / 1000, to: loop.toMs / 1000 } : null}
        />
      </span>
    </span>
  );
}
