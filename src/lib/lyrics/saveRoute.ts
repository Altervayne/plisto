/*
 * Where a lyrics save lands for one track, from the chosen target, whether a .lrc already sits beside
 * the file, and whether the music file's format can hold lyrics in its tags. Pure: the editor hands in
 * the facts. An existing .lrc is saved to the .lrc, so a tag-only save is never hidden behind the .lrc
 * that wins on read; lyrics read from a tag field go back to that field; "Both" on a file that cannot hold lyrics saves the .lrc only.
 */

// -- Utils Imports --
import { spliceFormat } from "../splice";

// -- Type Imports --
import type { LyricsTarget } from "../../state/preferences/store";

/** What a save does, and what the editor says about it. */
export interface SaveRoute {
  /** Where the save lands; "none" when the format blocks it. */
  writes: "sidecar" | "tags" | "both" | "none";
  /** The line the editor shows above the foot, or null. */
  line: "format" | "onlyLrc" | null;
  /** Whether the foot names the chosen target. */
  showTarget: boolean;
}

/** Whether the table lists the format of `ext` as one whose tags hold lyrics. */
export function holdsLyrics(lyricsFormats: readonly string[], ext: string): boolean {
  const format = spliceFormat(ext);
  return format != null && lyricsFormats.includes(format);
}

export function saveRoute(input: {
  target: LyricsTarget;
  hasSidecar: boolean;
  canHold: boolean;
  /** The shown lyrics came from a tag field of the music file. */
  fromTagField?: boolean;
}): SaveRoute {
  const { target, hasSidecar, canHold, fromTagField = false } = input;
  if (!hasSidecar && fromTagField && canHold) return { writes: "tags", line: null, showTarget: target !== "sidecar" };
  if (target === "sidecar") return { writes: "sidecar", line: null, showTarget: false };
  if (target === "tags") {
    if (hasSidecar) return { writes: "sidecar", line: null, showTarget: false };
    return canHold
      ? { writes: "tags", line: null, showTarget: true }
      : { writes: "none", line: "format", showTarget: true };
  }
  return canHold
    ? { writes: "both", line: null, showTarget: true }
    : { writes: "sidecar", line: "onlyLrc", showTarget: true };
}
