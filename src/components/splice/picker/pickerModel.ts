/*
 * The file picker's model: library tracks and recent files as rows, the recent / longest / matches view
 * over them, and the keyboard targeting that skips rows which cannot open. Search runs through the
 * finder's token matcher over the finder's track fields, so a match here is a match in the finder.
 */

// -- Utils Imports --
import { trackFields, trackLabel } from "../../finder/finderIndex";
import { scoreEntry } from "../../finder/finderMatch";
import { matchesTokens, searchTokens } from "../../../lib/tokenMatch";
import { foldPath } from "../../../lib/trimReplace";
import { canSplice } from "../../../lib/splice";
import { SHOW } from "../../../state/trackEditor/editorRecents";
import { resolveTrackAlbum } from "../../tracks/trackAlbum";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../../types";
import type { EditorSource } from "../../../state/shell/store";
import type { ResolvedRecent } from "../../../state/trackEditor/editorRecents";

/** Why a row cannot open, or "ok". The UI words the reason. */
export type RowState = "ok" | "gone" | "unsupported";

export interface PickerRow {
  key: string;
  source: EditorSource;
  title: string;
  meta: string;
  secs: number | null;
  format: string;
  state: RowState;
  outside: boolean;
  folder: string | null;
  // Folded search fields; empty for an outside file, which search never reaches.
  fields: string[];
}

export type ViewLabel = "recent" | "longest" | "matches";

export interface PickerView {
  rows: PickerRow[];
  label: ViewLabel;
  // The full count behind the label, past the render cap.
  count: number;
  // The row typing targets: the first openable match, or -1 (an empty query targets nothing).
  target: number;
}

/** The chip's threshold, and the most rows a view renders. */
export const LONG_SECS = 900;
export const ROW_CAP = 50;

/** The row key of a source, matching `PickerRow.key`. */
export function sourceKey(source: EditorSource): string {
  return source.kind === "track" ? `track:${source.trackId}` : `file:${foldPath(source.path)}`;
}

function parentDir(path: string): string {
  const cut = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return cut > 0 ? path.slice(0, cut) : "";
}

function stateOf(track: TrackRow): RowState {
  if (track.missing_at != null) return "gone";
  return canSplice(track.ext) ? "ok" : "unsupported";
}

function metaOf(track: TrackRow, albumName: string | null): string {
  const artist = track.artist_edit ?? track.raw_artist;
  return [artist, albumName].filter(Boolean).join(" - ");
}

/** The row for one library track. */
export function libraryRow(track: TrackRow, albumIndex: Map<number, AlbumRow>): PickerRow {
  const fields = trackFields(track, albumIndex);
  return {
    key: `track:${track.id}`,
    source: { kind: "track", trackId: track.id },
    title: trackLabel(track),
    meta: metaOf(track, resolveTrackAlbum(track, albumIndex)),
    secs: track.duration_secs,
    format: track.ext.toUpperCase(),
    state: stateOf(track),
    outside: false,
    folder: null,
    fields,
  };
}

/** One row per library track, gone and unsupported ones included (they dim). */
export function libraryRows(tracks: TrackRow[], albumIndex: Map<number, AlbumRow>): PickerRow[] {
  return tracks.map((track) => libraryRow(track, albumIndex));
}

/**
 * The rows for resolved recents. An outside file dims as gone when its folder is absent, or as
 * unsupported when its extension cannot be cut. `folderPresent` answers by folded folder path; an
 * unanswered probe counts as present so the row renders at once.
 */
export function recentRows(
  recents: ResolvedRecent[],
  albumIndex: Map<number, AlbumRow>,
  folderPresent: (folder: string) => boolean,
): PickerRow[] {
  return recents.map((recent): PickerRow => {
    if (recent.kind === "track") return libraryRow(recent.track, albumIndex);
    const { path, name, ext, secs } = recent.ref;
    const folder = parentDir(path);
    return {
      key: `file:${foldPath(path)}`,
      source: { kind: "file", path },
      title: name,
      meta: folder,
      secs,
      format: ext.toUpperCase(),
      state: !folderPresent(folder) ? "gone" : canSplice(ext) ? "ok" : "unsupported",
      outside: true,
      folder,
      fields: [],
    };
  });
}

/** The index of the first row that can open, or -1. */
export function firstOpenable(rows: PickerRow[]): number {
  return rows.findIndex((row) => row.state === "ok");
}

/** The next openable row from `from` in `dir`, or `from` when none is left. -1 starts before the list. */
export function stepOpenable(rows: PickerRow[], from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < rows.length; i += dir) {
    if (rows[i].state === "ok") return i;
  }
  return from;
}

function byTitle(a: PickerRow, b: PickerRow): number {
  return a.title.localeCompare(b.title);
}

/**
 * What the picker lists. No query and no chip: the recents, `SHOW` of them. The chip on, no query: the
 * library files of at least `LONG_SECS`, longest first, targeting the first openable row. A query: the matching library rows by score then
 * title, narrowed by the chip when on. A view shows at most `ROW_CAP` rows; `count` is the full total.
 */
export function pickerView(input: {
  rows: PickerRow[];
  recents: PickerRow[];
  query: string;
  long: boolean;
}): PickerView {
  const { rows, recents, query, long } = input;
  const tokens = searchTokens(query);
  const pool = long ? rows.filter((row) => row.secs != null && row.secs >= LONG_SECS) : rows;

  if (tokens.length > 0) {
    const scored = pool
      .filter((row) => matchesTokens(row.fields, tokens))
      .map((row) => ({ row, score: scoreEntry(row.fields, tokens) }))
      .sort((a, b) => b.score - a.score || byTitle(a.row, b.row));
    const shown = scored.slice(0, ROW_CAP).map((hit) => hit.row);
    return { rows: shown, label: "matches", count: scored.length, target: firstOpenable(shown) };
  }
  if (long) {
    const sorted = [...pool].sort((a, b) => (b.secs ?? 0) - (a.secs ?? 0) || byTitle(a, b));
    const shown = sorted.slice(0, ROW_CAP);
    return { rows: shown, label: "longest", count: sorted.length, target: firstOpenable(shown) };
  }
  const shown = recents.slice(0, SHOW);
  return { rows: shown, label: "recent", count: shown.length, target: -1 };
}
