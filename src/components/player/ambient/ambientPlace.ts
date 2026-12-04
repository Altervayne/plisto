// -- Type Imports --
import type { CoverPosition } from "../../../state/preferences/store";
import type { VisCoverPlace } from "../../../visRuntime/protocol";

/** The layout facts of ambient mode that move the visible cover tile or the anchor. */
export interface AmbientLayoutFacts {
  place: VisCoverPlace;
  // Karaoke is on and shrinks the corner tile.
  karaoke: boolean;
  // The lyric box is on the stage.
  lyricBox: boolean;
  // The visualizer sheet is open and lifts the stage's content.
  sheetOpen: boolean;
}

/** Where ambient mode shows the cover: karaoke always takes the corner, otherwise the stored position. */
export function ambientPlace(position: CoverPosition, karaoke: boolean): VisCoverPlace {
  if (karaoke) return "corner";
  return position === "centered" ? "center" : "corner";
}

/** Whether the centered row rises to leave the lyric box room under it. The corner tile never moves for it. */
export function rowLifted(place: VisCoverPlace, lyricBox: boolean): boolean {
  return place === "center" && lyricBox;
}

/**
 * The visualizers' frame key in ambient mode: one token per fact that moves the tile or the anchor, so every
 * such move opens a follow window and the scenes read the tile where it is drawn.
 */
export function ambientFrameKey({ place, karaoke, lyricBox, sheetOpen }: AmbientLayoutFacts): string {
  return [place, karaoke ? "karaoke" : "", rowLifted(place, lyricBox) ? "lyrics" : "", sheetOpen ? "sheet" : ""].join(
    "|",
  );
}

/**
 * A layout fact read from the track's lyrics, held at its last settled value while the next track's lyrics
 * load, so the layout does not drop and return on every track change. With no settled value yet it is false.
 */
export function heldWhileLoading(loading: boolean, value: boolean, settled: boolean | null): boolean {
  if (loading) return settled ?? false;
  return value;
}
