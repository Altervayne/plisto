/*
 * The add popover's search: one index over filed albums, singles and present tracks, matched by the
 * same folded-token rule the finder and All Tracks use. An empty query offers the most recent few of
 * each. Pure and deterministic; the index builds once per library change.
 */

// -- Unit Imports --
import { trackFields, trackLabel } from "../../finder/finderIndex";
import { membersOf } from "./pinItems";
import { matchesTokens, searchTokens } from "../../../lib/tokenMatch";
import { searchFold } from "../../../lib/fold";
import { resolveTrackAlbum } from "../../tracks/trackAlbum";

// -- Type Imports --
import type { PinLookup } from "./pinItems";
import type { TrackRow } from "../../../types";

/** What a row stands for. */
export type PinScope = "album" | "single" | "track";

/** One thing the popover can add. A single is added as its member track, an album as itself. */
export interface PinCandidate {
  kind: PinScope;
  /** What the add writes: a track id, or an album id for an album. */
  targetId: number;
  /** Whose cover the row draws: the album's for an album or single, the track's otherwise. */
  coverId: number;
  title: string;
  artist: string;
  /** A track's filed album. */
  album: string | null;
  year: number | null;
  /** Folded text, the title first. */
  fields: string[];
  /** Recency for the empty query. */
  recent: number;
}

/** The searchable rows by kind, albums and singles newest first. */
export interface PinIndex {
  album: PinCandidate[];
  single: PinCandidate[];
  track: PinCandidate[];
}

/** The scope the toggle picks: one kind, or all three. */
export type PinSearchScope = "all" | PinScope;

/** How many rows each kind shows, in All and when it is the one scope. */
const LIMIT_ALL: Record<PinScope, number> = { album: 6, single: 4, track: 6 };
export const LIMIT_ONE = 30;
/** How many tracks an empty query offers. */
const RECENT_TRACKS = 5;

/** Builds the index. `untitled` names an album with no title. */
export function buildPinIndex(lookup: PinLookup, untitled: string): PinIndex {
  const index: PinIndex = { album: [], single: [], track: [] };
  for (const album of lookup.albumById.values()) {
    if (album.kind === "single") {
      const member = membersOf(lookup, album.id)[0];
      if (!member) continue;
      const title = member.title_edit ?? album.title ?? trackLabel(member);
      const artist = member.artist_edit ?? album.album_artist ?? member.raw_artist ?? "";
      index.single.push({
        kind: "single",
        targetId: member.id,
        coverId: album.id,
        title,
        artist,
        album: null,
        year: album.year,
        fields: [searchFold(title), searchFold(artist)],
        recent: album.created_at,
      });
    } else {
      const title = album.title ?? untitled;
      const artist = album.album_artist ?? "";
      index.album.push({
        kind: "album",
        targetId: album.id,
        coverId: album.id,
        title,
        artist,
        album: null,
        year: album.year,
        fields: [searchFold(title), searchFold(artist)],
        recent: album.created_at,
      });
    }
  }
  index.album.sort((a, b) => b.recent - a.recent || a.targetId - b.targetId);
  index.single.sort((a, b) => b.recent - a.recent || a.targetId - b.targetId);
  for (const track of lookup.trackById.values()) {
    if (track.missing_at != null) continue;
    index.track.push(trackCandidate(track, lookup));
  }
  return index;
}

function trackCandidate(track: TrackRow, lookup: PinLookup): PinCandidate {
  return {
    kind: "track",
    targetId: track.id,
    coverId: track.id,
    title: trackLabel(track),
    artist: (track.artist_edit ?? track.raw_artist) ?? "",
    album: resolveTrackAlbum(track, lookup.albumIndex),
    year: null,
    fields: trackFields(track, lookup.albumIndex),
    recent: track.added_at ?? 0,
  };
}

/** The first `limit` candidates matching the tokens, those matching in the title ahead of the rest. */
function matching(list: PinCandidate[], tokens: string[], limit: number): PinCandidate[] {
  const titled: PinCandidate[] = [];
  const other: PinCandidate[] = [];
  for (const candidate of list) {
    if (!matchesTokens(candidate.fields, tokens)) continue;
    (matchesTokens(candidate.fields.slice(0, 1), tokens) ? titled : other).push(candidate);
    if (titled.length >= limit) break;
  }
  return [...titled, ...other].slice(0, limit);
}

/** The newest `limit` tracks in one pass over the list. */
function newestTracks(list: PinCandidate[], limit: number): PinCandidate[] {
  const best: PinCandidate[] = [];
  for (const candidate of list) {
    if (best.length === limit && candidate.recent <= best[limit - 1].recent) continue;
    best.push(candidate);
    best.sort((a, b) => b.recent - a.recent);
    if (best.length > limit) best.pop();
  }
  return best;
}

/** The rows to show by kind: matches for a query, the most recent few for none. */
export function searchPinIndex(
  index: PinIndex,
  query: string,
  scope: PinSearchScope,
): Record<PinScope, PinCandidate[]> {
  const tokens = searchTokens(query);
  const cap = (kind: PinScope) => (scope === "all" ? LIMIT_ALL[kind] : LIMIT_ONE);
  const out: Record<PinScope, PinCandidate[]> = { album: [], single: [], track: [] };
  for (const kind of ["album", "single", "track"] as const) {
    if (scope !== "all" && scope !== kind) continue;
    out[kind] =
      tokens.length > 0
        ? matching(index[kind], tokens, cap(kind))
        : kind === "track"
          ? newestTracks(index.track, scope === "all" ? RECENT_TRACKS : LIMIT_ONE)
          : index[kind].slice(0, cap(kind));
  }
  return out;
}

/** The key a candidate is stored under, matching `rowKey`: a single or track by its track, an album by itself. */
export function candidateKey(candidate: PinCandidate): string {
  return candidate.kind === "album" ? `album:${candidate.targetId}` : `track:${candidate.targetId}`;
}
