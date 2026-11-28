/*
 * The Lyrics workspace's rows, built from the library: every present track with its effective title,
 * The rows are every track with its effective title, artist and resolved album folded for search, sorted
 * by title. A track gone from disk keeps its row, marked, so a door to it still lands.
 */

// -- Utils Imports --
import { searchFold } from "../../lib/fold";
import { resolveTrackAlbum } from "../tracks/trackAlbum";

// -- Type Imports --
import type { LyricsEntry } from "../../state/lyrics/listModel";
import type { AlbumRow, TrackRow } from "../../types";

/** The entries for the present tracks, title order, ties by id. */
export function buildLyricsEntries(
  tracks: readonly TrackRow[],
  albumIndex: Map<number, AlbumRow>,
): LyricsEntry[] {
  const entries: Array<LyricsEntry & { sortKey: string }> = [];
  for (const track of tracks) {
    const title = track.title_edit ?? track.raw_title ?? track.filename;
    const artist = (track.artist_edit ?? track.raw_artist) || null;
    const album = resolveTrackAlbum(track, albumIndex);
    const fields = [searchFold(title)];
    if (artist) fields.push(searchFold(artist));
    if (album) fields.push(searchFold(album));
    // `words` never reaches the row: the projection already folds it into `synced`.
    entries.push({ id: track.id, title, artist, album, fields, kind: track.lyrics ?? null, missing: track.missing_at != null, sortKey: fields[0] });
  }
  entries.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id - b.id));
  return entries;
}
