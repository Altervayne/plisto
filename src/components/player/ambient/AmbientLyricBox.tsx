// -- Framework Imports --
import { useMemo, useState } from "react";
import type { RefObject } from "react";

// -- State Imports --
import { useAmbientKaraoke, useAmbientKaraokeSweep, usePlayerColumn } from "../../../state/preferences/store";
import { boxSlots } from "../../../state/player/lyricBoxRows";
import { buildTimeline } from "../../../state/player/lyricsTimeline";
import { lyricBoxShows } from "./lyricBoxShows";
import { useLyrics } from "../../../state/player/useLyrics";
import { useLyricsLine } from "../../../state/player/useLyricsLine";

// -- Component Imports --
import { KaraokeLine } from "./Karaoke";

// -- Type Imports --
import type { LyricsDoc } from "../../../types";
import type { LyricsTimeline } from "../../../state/player/lyricsTimeline";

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
  const box = useLyricBox(trackId);
  const karaoke = useAmbientKaraoke();
  const sweep = useAmbientKaraokeSweep();
  if (!box) return null;
  return (
    <LyricBoxLines
      key={trackId}
      doc={box.doc}
      timeline={box.timeline}
      boxRef={boxRef}
      karaoke={karaoke}
      sweep={sweep}
    />
  );
}

/** The lyrics the box shows, or null when it is off the stage. */
function useLyricBox(trackId: number): { doc: LyricsDoc; timeline: LyricsTimeline } | null {
  const { shape, doc } = useLyrics(trackId);
  const onLyrics = usePlayerColumn() === "lyrics";
  const karaoke = useAmbientKaraoke();
  const timeline = useMemo(() => (doc ? buildTimeline(doc) : null), [doc]);
  if (!doc || !timeline || !lyricBoxShows(shape, timeline, onLyrics, karaoke)) return null;
  return { doc, timeline };
}

/** Whether the lyric box is on the stage, which the centered layout makes room for. */
export function useLyricBoxShown(trackId: number): boolean {
  return useLyricBox(trackId) != null;
}

function LyricBoxLines({
  doc,
  timeline,
  boxRef,
  karaoke,
  sweep,
}: {
  doc: LyricsDoc;
  timeline: LyricsTimeline;
  boxRef: RefObject<HTMLDivElement | null>;
  karaoke: boolean;
  sweep: boolean;
}) {
  const row = useLyricsLine(timeline);
  const { rows } = timeline;
  if (karaoke) {
    return <KaraokeRows doc={doc} timeline={timeline} row={row} boxRef={boxRef} sweep={sweep} />;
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

/**
 * The karaoke box's rows, each keyed by its row so it glides to its new role on a line change. Only a
 * one-step advance moves; any other change of line snaps in place.
 */
function KaraokeRows({
  doc,
  timeline,
  row,
  boxRef,
  sweep,
}: {
  doc: LyricsDoc;
  timeline: LyricsTimeline;
  row: number;
  boxRef: RefObject<HTMLDivElement | null>;
  sweep: boolean;
}) {
  const stepped = useStepped(row);
  const { rows } = timeline;
  return (
    <div
      ref={boxRef}
      className={`${styles.box} ${styles.karaoke}${stepped ? "" : ` ${styles.still}`}`}
      aria-hidden="true"
    >
      {boxSlots(timeline, row).map((slot) => (
        <div key={slot.row} className={styles.slot} data-role={slot.role} dir="auto">
          {slot.role === "current" || rows[slot.row].gap ? (
            <KaraokeLine doc={doc} timeline={timeline} row={slot.row} sweep={sweep} arriving={stepped} />
          ) : (
            rows[slot.row].text
          )}
        </div>
      ))}
    </div>
  );
}

/** Whether `row` came one step after the row before it. It holds until the row changes again. */
function useStepped(row: number): boolean {
  const [seen, setSeen] = useState({ row, stepped: false });
  if (seen.row === row) return seen.stepped;
  const stepped = row === seen.row + 1;
  setSeen({ row, stepped });
  return stepped;
}
