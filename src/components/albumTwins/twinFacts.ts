/*
 * The facts one album shows in a same-named group: counts and length, year, genre, where its cover comes
 * from, when it was added, and its first tracks. Pure, so the card only lays them out. A fact that differs
 * across the group reads in full ink, a shared one stays dim.
 */

// -- Utils Imports --
import { formatDuration, formatTotalLength, presentSeconds } from "../../lib/format";

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { Locale } from "../../i18n/types";
import type { AlbumRow, AlbumTrackRow } from "../../types";

/** How many tracks a copy lists before "and N more". */
export const PEEK_TRACKS = 3;

export type TwinFact = "artist" | "tracks" | "year" | "genre" | "cover";

/** One listed track: its shown number, title and length. */
export interface TrackPeek {
  id: number;
  no: string;
  title: string;
  length: string;
}

export interface TwinFacts {
  albumId: number;
  title: string;
  artist: string | null;
  lines: Record<TwinFact, string>;
  added: string;
  peek: TrackPeek[];
  more: number;
}

// English reads "Mar 2024" beside the French "mars 2024".
const DATE_TAGS: Record<Locale, string> = { en: "en-GB", fr: "fr-FR" };

/** A unix-seconds stamp as its month and year. */
export function monthYear(secs: number, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_TAGS[locale], { month: "short", year: "numeric" }).format(
    new Date(secs * 1000),
  );
}

function peekOf(row: AlbumTrackRow): TrackPeek {
  const disc = row.disc_no ?? 1;
  const no = row.track_no == null ? "" : `${disc > 1 ? `${disc}.` : ""}${row.track_no}`;
  return {
    id: row.track_id,
    no,
    title: row.title_override ?? row.raw_title ?? row.filename,
    length: formatDuration(row.duration_secs),
  };
}

// Album order: disc, then track number with unset numbers last, then track id.
function byAlbumOrder(a: AlbumTrackRow, b: AlbumTrackRow): number {
  const no = (r: AlbumTrackRow) => r.track_no ?? Number.MAX_SAFE_INTEGER;
  return (a.disc_no ?? 1) - (b.disc_no ?? 1) || no(a) - no(b) || a.track_id - b.track_id;
}

/** The facts of one album from its row and its members; the first tracks are taken in album order. */
export function describeTwin(
  album: AlbumRow,
  members: AlbumTrackRow[],
  untitled: string,
  t: Translate,
  locale: Locale,
): TwinFacts {
  const blankArtist = album.album_artist == null || album.album_artist.trim() === "";
  return {
    albumId: album.id,
    title: album.title ?? untitled,
    artist: blankArtist ? null : album.album_artist,
    lines: {
      artist: blankArtist ? t((d) => d.albumTwins.noArtist) : (album.album_artist as string),
      tracks: t((d) => d.albumTwins.tracksLength, {
        tracks: t((d) => d.tracks.count, { n: members.length }),
        length: formatTotalLength(presentSeconds(members), t),
      }),
      year: album.year == null ? t((d) => d.albumTwins.noYear) : t((d) => d.albumTwins.year, { year: album.year }),
      genre: album.genre == null || album.genre.trim() === "" ? t((d) => d.albumTwins.noGenre) : album.genre,
      cover:
        album.cover_id == null ? t((d) => d.albumTwins.coverFromTracks) : t((d) => d.albumTwins.coverSet),
    },
    added: t((d) => d.albumTwins.added, { date: monthYear(album.created_at, locale) }),
    peek: [...members].sort(byAlbumOrder).slice(0, PEEK_TRACKS).map(peekOf),
    more: Math.max(0, members.length - PEEK_TRACKS),
  };
}

/** The facts whose wording is not the same on every album of the group. */
export function differingFacts(all: TwinFacts[]): Set<TwinFact> {
  const out = new Set<TwinFact>();
  const facts: TwinFact[] = ["artist", "tracks", "year", "genre", "cover"];
  for (const fact of facts) {
    if (new Set(all.map((f) => f.lines[fact])).size > 1) out.add(fact);
  }
  return out;
}
