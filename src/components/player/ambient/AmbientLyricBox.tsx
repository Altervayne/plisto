// -- Framework Imports --
import { useMemo } from "react";
import type { RefObject } from "react";

// -- State Imports --
import { useAmbientKaraoke, useAmbientKaraokeSweep, usePlayerColumn } from "../../../state/preferences/store";
import { boxRows, NEXT_COUNT } from "../../../state/player/lyricBoxRows";
import { buildTimeline } from "../../../state/player/lyricsTimeline";
import { useLyrics } from "../../../state/player/useLyrics";
import { useLyricsLine } from "../../../state/player/useLyricsLine";

// -- Component Imports --
import { KaraokeLine } from "./Karaoke";

// -- Type Imports --
import type { LyricsDoc } from "../../../types";

// -- Style Imports --
import styles from "./AmbientLyricBox.module.css";

/**
 * The lyric lines low in the centre of ambient mode: the current and next line, or in karaoke mode the
 * previous line, the current one and three next-up lines. It shows only while the Player's
 * column is on Lyrics and the track has synced lines; plain lyrics and no lyrics leave the stage as it is.
 * The box has a fixed width and reserves two lines for each line, so a short or a long line never moves
 * it, and `boxRef` is its fixed rect for the visualizer hush. It is aria-hidden: the Player's column
 * carries the text. In karaoke mode the box is larger, shows with synced lyrics whichever column the
 * Player is on, and sweeps the current line unless the sweep is switched off.
 */
export function AmbientLyricBox({
  trackId,
  boxRef,
}: {
  trackId: number;
  boxRef: RefObject<HTMLDivElement | null>;
}) {
  const lyrics = useLyrics(trackId);
  const onLyrics = usePlayerColumn() === "lyrics";
  const karaoke = useAmbientKaraoke();
  const sweep = useAmbientKaraokeSweep();
  if (lyrics.shape !== "synced" || !lyrics.doc || !(onLyrics || karaoke)) return null;
  return <LyricBoxLines key={trackId} doc={lyrics.doc} boxRef={boxRef} karaoke={karaoke} sweep={sweep} />;
}

function LyricBoxLines({
  doc,
  boxRef,
  karaoke,
  sweep,
}: {
  doc: LyricsDoc;
  boxRef: RefObject<HTMLDivElement | null>;
  karaoke: boolean;
  sweep: boolean;
}) {
  const timeline = useMemo(() => buildTimeline(doc), [doc]);
  const row = useLyricsLine(timeline);
  if (timeline.rows.length === 0) return null;
  const { rows } = timeline;
  if (karaoke) {
    const { prev, next } = boxRows(timeline, row);
    return (
      <div ref={boxRef} className={`${styles.box} ${styles.karaoke}`} aria-hidden="true">
        <div key={`p${row}`} className={styles.prev} dir="auto">
          {prev?.text}
        </div>
        <div key={`c${row}`} className={styles.current} dir="auto">
          <KaraokeLine doc={doc} timeline={timeline} row={row} sweep={sweep} />
        </div>
        {Array.from({ length: NEXT_COUNT }, (_, i) => (
          <div key={`n${row}:${i}`} className={styles.next} dir="auto">
            {next[i]?.text}
          </div>
        ))}
      </div>
    );
  }
  // Before the first line the box holds the opening line as the next one.
  const current = row >= 0 ? rows[row] : null;
  const next = rows[row + 1] ?? null;
  return (
    <div ref={boxRef} className={styles.box} aria-hidden="true">
      <div key={`c${row}`} className={styles.current} dir="auto">
        {current?.text}
      </div>
      <div key={`n${row}`} className={styles.next} dir="auto">
        {next?.text}
      </div>
    </div>
  );
}
