/*
 * The records behind every genre, built in one pass over the tracks: its albums, its singles and the
 * tracks that sit on neither.
 */

// -- Type Imports --
import type { AlbumRow, AlbumTrackRow, TrackRow } from "../../types";

export interface GenreAlbum {
  album: AlbumRow;
  /** How many of the album's tracks carry the genre. */
  tracks: number;
}

export interface GenreRecords {
  /** Most tracks of the genre first. */
  albums: GenreAlbum[];
  singles: GenreAlbum[];
  /** On no album or single, in the order of the given tracks. */
  loose: TrackRow[];
}

/** Genre id to its records; `albums` holds the singles too. A genre on no track has no entry. */
export function buildGenreRecords(
  tracks: TrackRow[],
  membership: Pick<AlbumTrackRow, "album_id" | "track_id">[],
  albums: AlbumRow[],
): Map<number, GenreRecords> {
  const albumById = new Map(albums.map((a) => [a.id, a]));
  // A track sits on one album or single at most.
  const albumOfTrack = new Map(membership.map((m) => [m.track_id, albumById.get(m.album_id)]));
  const building = new Map<number, { albums: Map<number, GenreAlbum>; loose: TrackRow[] }>();
  for (const track of tracks) {
    const album = albumOfTrack.get(track.id);
    for (const id of track.genre_ids) {
      let records = building.get(id);
      if (records === undefined) building.set(id, (records = { albums: new Map(), loose: [] }));
      const held = album && records.albums.get(album.id);
      if (album === undefined) records.loose.push(track);
      else if (held) held.tracks += 1;
      else records.albums.set(album.id, { album, tracks: 1 });
    }
  }
  const out = new Map<number, GenreRecords>();
  for (const [id, r] of building) {
    const sorted = [...r.albums.values()].sort((a, b) => b.tracks - a.tracks || a.album.id - b.album.id);
    out.set(id, {
      albums: sorted.filter((a) => a.album.kind === "album"),
      singles: sorted.filter((a) => a.album.kind === "single"),
      loose: r.loose,
    });
  }
  return out;
}
