// -- Type Imports --
import type { PlaybackSource, PlayFrom } from "../../types";

/**
 * Where a play from `source` came from, for the play log, when the caller names nothing more specific.
 * Every plain track list (All Tracks, Files, Unsorted, Singles) reads as `tracks`.
 */
export function playFromSource(source: PlaybackSource): PlayFrom {
  switch (source.kind) {
    case "album":
    case "single":
    case "playlist":
      return { kind: source.kind, id: source.id };
    case "history":
      return { kind: "history" };
    case "files":
    case "tracks":
    case "singles":
    case "unsorted":
      return { kind: "tracks" };
  }
}
