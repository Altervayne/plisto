// -- Icon Imports --
import { Pause, Play, Square } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";

// -- Utils Imports --
import { formatDuration } from "../../../lib/format";

// -- Type Imports --
import type { LyricsTransport as Transport } from "./useLyricsTransport";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsTransport.module.css";

const ICON = { size: 15, strokeWidth: 1.8, "aria-hidden": true } as const;

/**
 * The editor's transport: Play and Pause on the main player, Preview and Stop on a preview, and the play
 * head over the length. The button keeps its own Enter and Space, so it never stamps.
 */
export function LyricsTransport({ transport }: { transport: Transport }) {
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
    <span className={styles.transport}>
      <QuietButton data-sounding={sounding ? "" : undefined} onClick={transport.toggle}>
        {icon}
        <span>{label}</span>
      </QuietButton>
      <span className={`${styles.elapsed} tabular`}>
        {formatDuration(transport.shownSecs)} / {formatDuration(transport.durationSecs)}
      </span>
    </span>
  );
}
