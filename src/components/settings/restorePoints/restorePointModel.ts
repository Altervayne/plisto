/*
 * The pure side of the restore points surface: what a row is called, what a restore loses, how the
 * unmatched tracks group, and the plain text the clipboard receives. Wording stays in the views.
 */

// -- Type Imports --
import type { RestoreResult } from "../../../state/restorePoints/store";
import type { RestorePointRow, RestoreSummary, UnmatchedGroup } from "../../../types";

/** The whitelisted action keys a point can be taken before. */
export type ActionKey =
  | "tags_apply"
  | "merge_duplicates"
  | "merge_albums"
  | "delete_albums"
  | "remove_root"
  | "purge"
  | "relocate"
  | "stamp"
  | "stamp_undo"
  | "trim_replace"
  | "merge_genres"
  | "remove_genres";

/** What a row is called: its reason, plus the action key when the point was taken before an action. */
export type PointKind =
  | { reason: "version"; version: string }
  | { reason: "daily" }
  | { reason: "restore" }
  | { reason: "action"; action: ActionKey | null };

const ACTION_KEYS: readonly string[] = [
  "tags_apply",
  "merge_duplicates",
  "merge_albums",
  "delete_albums",
  "remove_root",
  "purge",
  "relocate",
  "stamp",
  "stamp_undo",
  "trim_replace",
  "merge_genres",
  "remove_genres",
];

/** The kind of a point. A version point is named for the version that made it. */
export function pointKind(row: RestorePointRow): PointKind {
  const version = row.status.kind === "ready" ? row.status.app_version : "";
  switch (row.reason) {
    case "version":
      return { reason: "version", version };
    case "action": {
      const detail = row.status.kind === "ready" ? row.status.detail : null;
      return { reason: "action", action: detail !== null && ACTION_KEYS.includes(detail) ? (detail as ActionKey) : null };
    }
    default:
      return { reason: row.reason };
  }
}

/** What a restore of one point loses, read from its dry run. Every field is a count or a flag. */
export interface LostItems {
  /** The point's tracks no longer in the library. */
  notFound: number;
  /** Albums and singles whose every track is gone. */
  notRecreated: number;
  /** Tracks the point holds nothing for, whose edits, genres and ratings are cleared. */
  cleared: number;
  /** Pinned albums the point does not hold, which become their tracks. */
  pinDissolved: number;
  /** Pinned albums that go with their album. */
  pinDropped: number;
  /** Notes that go with an album the point does not bring back. */
  notesDropped: number;
  /** No track of the point is in the library: nothing of it comes back. */
  allUnmatched: boolean;
}

export function lostItems(summary: RestoreSummary): LostItems {
  return {
    notFound: summary.unmatched_tracks,
    notRecreated: summary.albums_not_recreated,
    cleared: summary.cleared_tracks,
    pinDissolved: summary.dissolved_pin_items,
    pinDropped: summary.dropped_pin_items,
    notesDropped: summary.dropped_notes,
    allUnmatched: summary.unmatched_tracks > 0 && summary.filed_tracks === 0,
  };
}

/**
 * What a restore does to ratings: a point taken before ratings keeps them as they are, a later one
 * brings back `n`. Null when it brings back none.
 */
export type RatingsFact = { kind: "kept" } | { kind: "back"; n: number } | null;

export function ratingsFact(summary: RestoreSummary): RatingsFact {
  if (summary.rated_tracks === null) return { kind: "kept" };
  return summary.rated_tracks > 0 ? { kind: "back", n: summary.rated_tracks } : null;
}

/**
 * What a restore does to pinned boxes: a point taken before them keeps them, save the pinned albums it
 * does not hold (`changed`); a later one replaces them with its `n`, zero included, as the playlist
 * count does.
 */
export type PinnedFact = { kind: "kept"; changed: boolean } | { kind: "back"; n: number };

export function pinnedFact(summary: RestoreSummary): PinnedFact {
  if (summary.pinned_boxes === null) {
    return { kind: "kept", changed: summary.dissolved_pin_items + summary.dropped_pin_items > 0 };
  }
  return { kind: "back", n: summary.pinned_boxes };
}

/**
 * What a restore does to album notes: a point taken before notes keeps the live ones, save those of
 * albums it does not bring back (`changed`); a later one brings back `n`. Null when it brings back none.
 */
export type NotesFact = { kind: "kept"; changed: boolean } | { kind: "back"; n: number } | null;

export function notesFact(summary: RestoreSummary): NotesFact {
  if (summary.noted_albums === null) return { kind: "kept", changed: summary.dropped_notes > 0 };
  return summary.noted_albums > 0 ? { kind: "back", n: summary.noted_albums } : null;
}

/** The sheet's prompt: a point taken before ratings leaves them out of what goes back. */
export function sheetPromptKey(summary: RestoreSummary): "sheetPrompt" | "sheetPromptBeforeRatings" {
  return summary.rated_tracks === null ? "sheetPromptBeforeRatings" : "sheetPrompt";
}

/** The cleared line: a point taken before ratings leaves them in place, so they are not among what is lost. */
export function clearedKey(summary: RestoreSummary): "cleared" | "clearedBeforeRatings" {
  return summary.rated_tracks === null ? "clearedBeforeRatings" : "cleared";
}

/** The unmatched groups by the heading they sit under; a single reads as an album. */
export interface GroupedUnmatched {
  albums: UnmatchedGroup[];
  playlists: UnmatchedGroup[];
  other: UnmatchedGroup[];
}

export function groupUnmatched(groups: UnmatchedGroup[]): GroupedUnmatched {
  const grouped: GroupedUnmatched = { albums: [], playlists: [], other: [] };
  for (const group of groups) {
    if (group.kind === "playlist") grouped.playlists.push(group);
    else if (group.kind === "other") grouped.other.push(group);
    else grouped.albums.push(group);
  }
  return grouped;
}

/** The headings the copied text uses, already in the active language. */
export interface CopyHeadings {
  albums: string;
  playlists: string;
  other: string;
}

/** The unmatched list as plain text: a heading per kind, a title per container, its paths indented. */
export function unmatchedText(groups: UnmatchedGroup[], headings: CopyHeadings): string {
  const grouped = groupUnmatched(groups);
  const blocks: string[] = [];
  const section = (heading: string, list: UnmatchedGroup[]) => {
    if (list.length === 0) return;
    const lines = [heading];
    for (const group of list) {
      if (group.title !== null) lines.push(group.title);
      for (const path of group.paths) lines.push(group.title !== null ? `  ${path}` : path);
    }
    blocks.push(lines.join("\n"));
  };
  section(headings.albums, grouped.albums);
  section(headings.playlists, grouped.playlists);
  section(headings.other, grouped.other);
  return blocks.join("\n\n");
}

/** A refusal because a scan holds the library: shown as a line, never as a sheet of its own. */
export function isBusyRefusal(result: RestoreResult | null): boolean {
  return result?.kind === "refused" && result.failure.key === "busy";
}

/**
 * Whether closing the sheet that shows `shown` should clear the stored result: it is still that result,
 * or it is a scan refusal that replaced it. Any other result is newer and stays.
 */
export function shouldClearResult(shown: RestoreResult, current: RestoreResult | null): boolean {
  return current === shown || isBusyRefusal(current);
}
