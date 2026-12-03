/*
 * A live Spotlight target drawn as the box reads it: its name, the line under it, its tracks in play
 * order, what a play sends and where a click opens. Rebuilt from the loaded rows on every change, so a
 * rename, a reorder or a new track shows at once. Pure.
 */

// -- Unit Imports --
import { compareMemberOrder } from "../../albums/albumLayout";
import { sourceForContainer } from "../../albums/playbackSource";
import { memberTitle, totalSecs } from "../../playlists/albumEntryPlay";
import { expansionSeconds } from "../../playlists/playlistExpand";
import { mosaicTiles } from "../spin/spinPool";
import { formatTotalLength } from "../../../lib/format";

// -- Type Imports --
import type { SpotlightKind } from "./spotlightTarget";
import type { SpinTile } from "../spin/spinPool";
import type { PlaylistExpansion } from "../../playlists/playlistExpand";
import type { NavTarget } from "../../shell/navVisibility";
import type {
  AlbumRow,
  AlbumTrackRow,
  PlaybackSource,
  PlaylistRow,
  PlaylistTrackRow,
  QueueBlock,
} from "../../../types";
import type { Translate } from "../../../i18n";

const DOT = " \u00b7 ";

/** One track row. An album's rows carry no artist, as in the album drawer. */
export interface SpotlightRow {
  trackId: number;
  title: string;
  artist: string | null;
  secs: number | null;
  gone: boolean;
}

/** Where the cover comes from: an album's art, a playlist's bound cover, or a mosaic of its tracks. */
export type SpotlightArt =
  { kind: "album"; id: number } | { kind: "playlist"; id: number } | { kind: "mosaic"; tiles: SpinTile[] };

/** A target as the box draws it. `rows` line up with `ids`, so row `i` plays from index `i`. */
export interface SpotlightView {
  kind: SpotlightKind;
  id: number;
  name: string;
  /** The line under the name: what it is and holds. */
  sub: string;
  art: SpotlightArt;
  rows: SpotlightRow[];
  ids: number[];
  blocks: QueueBlock[];
  source: PlaybackSource;
}

/** A slot's title: the edit over the raw tag over the filename. */
function slotTitle(slot: PlaylistTrackRow): string {
  return slot.title ?? slot.raw_title ?? slot.filename;
}

/** A playlist over its expansion. Its cover is the bound one, else a mosaic of its tracks' albums. */
export function playlistView(
  playlist: PlaylistRow,
  expansion: PlaylistExpansion,
  albumIndex: Map<number, AlbumRow>,
  untitled: string,
  t: Translate,
): SpotlightView {
  const rows: SpotlightRow[] = expansion.entries.flatMap((entry) =>
    entry.kind === "track"
      ? [
          {
            trackId: entry.slot.track_id,
            title: slotTitle(entry.slot),
            artist: entry.slot.artist ?? entry.slot.raw_artist,
            secs: entry.slot.duration_secs,
            gone: entry.slot.missing_at != null,
          },
        ]
      : entry.members.map((member) => ({
          trackId: member.track_id,
          title: memberTitle(member),
          artist: member.artist_override ?? member.raw_artist,
          secs: member.duration_secs,
          gone: member.missing_at != null,
        })),
  );
  const count = expansion.count ?? playlist.track_count;
  const secs = expansionSeconds(expansion);
  const name = playlist.name ?? untitled;
  return {
    kind: "playlist",
    id: playlist.id,
    name,
    sub: [
      t((d) => d.home.item.playlist),
      t((d) => d.home.item.tracks, { n: count }),
      ...(secs ? [formatTotalLength(secs, t)] : []),
    ].join(DOT),
    art:
      playlist.cover_id != null
        ? { kind: "playlist", id: playlist.id }
        : { kind: "mosaic", tiles: mosaicTiles(expansion.ids, albumIndex) },
    rows,
    ids: expansion.ids,
    blocks: expansion.blocks,
    source: { kind: "playlist", id: playlist.id, label: name },
  };
}

/** An album over its members, in album order. */
export function albumView(
  album: AlbumRow,
  members: readonly AlbumTrackRow[],
  untitled: string,
  t: Translate,
): SpotlightView {
  const ordered = [...members].sort(compareMemberOrder);
  const secs = totalSecs(ordered);
  return {
    kind: "album",
    id: album.id,
    name: album.title ?? untitled,
    sub: [
      ...(album.album_artist ? [album.album_artist] : []),
      ...(album.year != null ? [String(album.year)] : []),
      t((d) => d.home.item.tracks, { n: ordered.length }),
      ...(secs ? [formatTotalLength(secs, t)] : []),
    ].join(DOT),
    art: { kind: "album", id: album.id },
    rows: ordered.map((member) => ({
      trackId: member.track_id,
      title: memberTitle(member),
      artist: null,
      secs: member.duration_secs,
      gone: member.missing_at != null,
    })),
    ids: ordered.map((member) => member.track_id),
    blocks: [],
    source: sourceForContainer(album, untitled),
  };
}

/** Where a target opens: a playlist on its own page, an album in the Collection with its drawer. */
export function openTarget(kind: SpotlightKind, id: number): NavTarget {
  return kind === "playlist" ? { playlist: id } : { segment: "albums", drawer: id };
}

/** What a click on the cover, the name or a track row does. */
export type SpotlightClick =
  | { kind: "play"; start: number }
  | { kind: "open"; target: NavTarget }
  | { kind: "reveal"; trackId: number }
  | { kind: "none" };

/**
 * A click with the player on plays the target from the row clicked, or from the top. With the player off
 * the cover and the name open the target, and a track row reveals its track in All Tracks. A gone row
 * does nothing.
 */
export function spotlightClick(view: SpotlightView, plays: boolean, row: number | null): SpotlightClick {
  const track = row != null ? view.rows[row] : undefined;
  if (track?.gone) return { kind: "none" };
  if (!plays)
    return track
      ? { kind: "reveal", trackId: track.trackId }
      : { kind: "open", target: openTarget(view.kind, view.id) };
  if (view.ids.length === 0) return { kind: "none" };
  return { kind: "play", start: row ?? 0 };
}
