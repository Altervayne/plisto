// -- Icon Imports --
import { Pause, Play, Square } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { SeekBar } from "../../player/SeekBar";

// -- Type Imports --
import type { LyricsTransport as Transport } from "./useLyricsTransport";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsTransport.module.css";

const ICON = { size: 15, strokeWidth: 1.8, "aria-hidden": true } as const;

/**
 * The editor's transport: Play and Pause on the main player, Preview and Stop on a preview, and the seek
 * bar with the play head and the length. The button and the bar keep their own keys, so they never stamp.
 * `onPointerSeek` runs once a pointer press on the button or the bar ends, so the timing list takes focus back.
 * `mark` shades a span of the song on the bar, in play time ms, as a looping line does.
 */
export function LyricsTransport({
  transport,
  onPointerSeek,
  mark = null,
}: {
  transport: Transport;
  onPointerSeek?: () => void;
  mark?: { fromMs: number; toMs: number } | null;
}) {
  const t = useT();
  const { source, sounding } = transport;
  let label: string;
  let icon;
  if (source === "main") {
    label = sounding ? t((d) => d.lyricsEditor.pause) : t((d) => d.lyricsEditor.play);
    icon = sounding ? <Pause {...ICON} /> : <Play {...ICON} />;
  } else {
    label = sounding ? t((d) => d.lyricsEditor.stop) : t((d) => d.lyricsEditor.preview);
    icon = sounding ? <Square {...ICON} /> : <Play {...ICON} />;
  }
  return (
    <span className={styles.transport} onPointerUp={onPointerSeek}>
      {/* A click never focuses the button, and the pointer-up hands focus to the list; Tab still reaches it. */}
      <QuietButton
        data-sounding={sounding ? "" : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={transport.toggle}
      >
        {icon}
        <span>{label}</span>
      </QuietButton>
      <span className={styles.seek}>
        <SeekBar
          position={transport.shownSecs}
          duration={transport.durationSecs}
          onSeek={(secs) => transport.seekTo(secs * 1000)}
          mark={mark ? { from: mark.fromMs / 1000, to: mark.toMs / 1000 } : null}
        />
      </span>
    </span>
  );
}
