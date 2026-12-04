// -- Type Imports --
import type { LyricsTimeline } from "../../../state/player/lyricsTimeline";
import type { LyricsShape } from "../../../state/player/useLyrics";

/**
 * Whether the ambient lyric box is on the stage: synced lyrics with at least one row, while the Player's
 * column is on Lyrics or karaoke is on. The box and the centered row's lift both read this, so they agree.
 */
export function lyricBoxShows(
  shape: LyricsShape,
  timeline: LyricsTimeline | null,
  onLyrics: boolean,
  karaoke: boolean,
): boolean {
  return shape === "synced" && timeline != null && timeline.rows.length > 0 && (onLyrics || karaoke);
}
