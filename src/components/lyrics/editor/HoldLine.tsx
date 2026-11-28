// -- Icon Imports --
import { Play } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";

// -- State Imports --
import { usePlayerStatus, useStreamPluginName } from "../../../state/player/store";
import { useLyricsHeld, useLyricsHold } from "../../../state/lyrics/hold";
import { useTrack } from "../../../state/store";

// -- Type Imports --
import type { TransportSource } from "./useLyricsTransport";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./HoldLine.module.css";

/** A track's title as the library shows it, null for no track. */
function useTitle(id: number | null): string | null {
  const track = useTrack(id ?? 0);
  if (id == null || !track) return null;
  return track.title_edit ?? track.raw_title ?? track.filename;
}

/**
 * What the editor's audio does to the user's music. Timing on the main player names its track. Under the
 * hold it says what comes back on leaving Lyrics, with "Resume my music" to end the hold now when there is
 * music to resume; a track the user started meanwhile keeps playing. Before the hold, music playing
 * keeps playing until the first Preview. `onResume` runs once "Resume my music" ended the hold.
 */
export function HoldLine({
  source,
  title,
  onResume,
}: {
  source: TransportSource;
  title: string;
  onResume: () => void;
}) {
  const t = useT();
  const held = useLyricsHeld();
  const status = usePlayerStatus();
  const plugin = useStreamPluginName();
  const heldTitle = useTitle(held?.trackId ?? null);
  const playingTitle = useTitle(status.track_id);

  let text: string | null = null;
  let good = false;
  if (source === "main") {
    text = t((d) => d.lyricsEditor.onPlayer, { song: title });
    good = true;
  } else if (held) {
    const song = held.plugin || heldTitle || "";
    if (held.kind === "dropped") {
      text = t((d) => d.lyricsEditor.heldDropped, { song });
      good = true;
    } else if (held.kind === "playing") text = t((d) => d.lyricsEditor.heldPlaying, { song });
    else if (held.kind === "stream") text = t((d) => d.lyricsEditor.heldStream, { plugin: song });
    else if (held.kind === "paused") text = t((d) => d.lyricsEditor.heldPaused, { song });
    else text = t((d) => d.lyricsEditor.heldNothing);
  } else if (status.playing && (plugin || playingTitle)) {
    text = t((d) => d.lyricsEditor.holdBefore, { song: plugin || playingTitle || "" });
    good = true;
  }
  if (!text) return null;

  const resumable = held?.kind === "playing" || held?.kind === "stream";
  return (
    <>
      <span className={styles.line}>
        <i className={good ? styles.good : undefined} aria-hidden="true" />
        <span>{text}</span>
      </span>
      {resumable ? (
        <QuietButton
          onClick={() => {
            useLyricsHold.getState().release();
            onResume();
          }}
        >
          <Play size={13} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.lyricsEditor.resumeMusic)}
        </QuietButton>
      ) : null}
    </>
  );
}
