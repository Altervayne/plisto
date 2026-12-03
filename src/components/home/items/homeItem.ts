/*
 * The Home item: one thing a list box shows - a track, an album, or a single - flattened to what the
 * three layouts draw and what a click needs. Builders read library rows once, so the layouts never join
 * rows themselves. A single is its album row plus its one member track: it reads as the single and plays
 * that track.
 */

// -- Utils Imports --
import { resolveTrackAlbum } from "../../tracks/trackAlbum";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../../types";
import type { Translate } from "../../../i18n";

/** What an item stands for. */
export type HomeItemKind = "track" | "album" | "single";

/** One item a list box draws. */
export interface HomeItem {
  /** Unique within a box: the kind's letter and the row id. */
  key: string;
  kind: HomeItemKind;
  /** The track id for a track, else the album id. */
  id: number;
  title: string;
  artist: string;
  /** A track's filed album; null for an album or a single. */
  album: string | null;
  year: number | null;
  /** A track's length, or the sum of a container's members. */
  durationSecs: number | null;
  trackCount: number;
  /** What a play sends, in order. */
  trackIds: number[];
  genreIds: number[];
  /** A gone item draws dimmed and never activates. */
  gone: boolean;
}

/** A track's displayed title: the edit over the raw tag over the filename. */
function trackTitle(track: TrackRow): string {
  return track.title_edit ?? track.raw_title ?? track.filename;
}

/** A library track as an item, its album resolved the way the walls read it. */
export function trackItem(track: TrackRow, albumIndex: Map<number, AlbumRow>): HomeItem {
  return {
    key: `t${track.id}`,
    kind: "track",
    id: track.id,
    title: trackTitle(track),
    artist: track.artist_edit ?? track.raw_artist ?? "",
    album: resolveTrackAlbum(track, albumIndex),
    year: track.year_edit ?? track.raw_year,
    durationSecs: track.duration_secs,
    trackCount: 1,
    trackIds: [track.id],
    genreIds: track.genre_ids,
    gone: track.missing_at != null,
  };
}

/** An album as an item over its member rows in play order. It reads gone only when every member is. */
export function albumItem(album: AlbumRow, members: TrackRow[], untitled: string): HomeItem {
  const lengths = members.map((row) => row.duration_secs ?? 0);
  return {
    key: `a${album.id}`,
    kind: "album",
    id: album.id,
    title: album.title ?? untitled,
    artist: album.album_artist ?? "",
    album: null,
    year: album.year,
    durationSecs: members.length > 0 ? lengths.reduce((sum, secs) => sum + secs, 0) : null,
    trackCount: album.track_count,
    trackIds: members.map((row) => row.id),
    genreIds: [],
    gone: members.length > 0 && members.every((row) => row.missing_at != null),
  };
}

/** A single as an item: its album row for identity, its member track for what plays. */
export function singleItem(single: AlbumRow, member: TrackRow): HomeItem {
  return {
    key: `s${single.id}`,
    kind: "single",
    id: single.id,
    title: member.title_edit ?? single.title ?? trackTitle(member),
    artist: member.artist_edit ?? single.album_artist ?? member.raw_artist ?? "",
    album: null,
    year: single.year ?? member.year_edit ?? member.raw_year,
    durationSecs: member.duration_secs,
    trackCount: 1,
    trackIds: [member.id],
    genreIds: member.genre_ids,
    gone: member.missing_at != null,
  };
}

export const DOT = " \u00b7 ";

/** The context line under a feature's title: a track's album, a container's kind with its count and year. */
export function featureLine(item: HomeItem, t: Translate): string | undefined {
  if (item.kind === "track") return item.album ?? undefined;
  const year = item.year != null ? [String(item.year)] : [];
  if (item.kind === "single") return [t((d) => d.home.item.single), ...year].join(DOT);
  return [t((d) => d.home.item.album), t((d) => d.home.item.tracks, { n: item.trackCount }), ...year].join(DOT);
}

/** The line under a list row's title: the artist, led by the kind for a container. */
export function rowLine(item: HomeItem, t: Translate): string {
  if (item.kind === "track") return item.artist;
  const kind = item.kind === "album" ? t((d) => d.home.item.album) : t((d) => d.home.item.single);
  return item.artist ? `${kind}${DOT}${item.artist}` : kind;
}

/** A list row's extra column when the box names none: where a track is from, a container's size and year. */
export function extraLine(item: HomeItem, t: Translate): string {
  const year = item.year != null ? String(item.year) : "";
  if (item.kind === "track") return item.album ? t((d) => d.home.item.fromAlbum, { album: item.album }) : "";
  if (item.kind === "single") return year;
  return [t((d) => d.home.item.tracks, { n: item.trackCount }), year].filter(Boolean).join(DOT);
}

/** An item's accessible name: its title and kind, or that it is gone. */
export function itemLabel(item: HomeItem, t: Translate): string {
  const title = item.title;
  if (item.gone) return t((d) => d.home.item.goneLabel, { title });
  if (item.kind === "album") return t((d) => d.home.item.albumLabel, { title });
  if (item.kind === "single") return t((d) => d.home.item.singleLabel, { title });
  return t((d) => d.home.item.trackLabel, { title });
}
