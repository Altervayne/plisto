/*
 * The same-named album detector. Plain albums bucket by folded title, then by folded album artist: a named
 * artist bucket of two or more is a twin set; an album with no artist joins the only named artist of its
 * title, or pairs with other blanks, and is only ever a possible twin. Different named artists never group.
 * A group whose every pair is dismissed is listed apart.
 */

// -- Utils Imports --
import { fold } from "../../lib/fold";

// -- Type Imports --
import type { AlbumPair, AlbumRow } from "../../types";

export type TwinTier = "twin" | "possible";
export type TwinReason = "same" | "yearsDiffer" | "noArtist" | "oneNoArtist";

export interface TwinGroup {
  /** Album ids ascending, joined by a comma. */
  key: string;
  tier: TwinTier;
  reason: TwinReason;
  /** Ascending. */
  albumIds: number[];
  /** The lowest-id album's title, as written. */
  title: string;
  /** The first named album artist by id, as written; null when no member has one. */
  artist: string | null;
  /** The distinct set years, ascending. */
  years: number[];
  /** Folded title, folded artist, lowest id: the list order. */
  sortKey: string;
}

export interface TwinResult {
  /** Groups with at least one undismissed pair. */
  groups: TwinGroup[];
  /** Groups whose every pair is dismissed. */
  dismissed: TwinGroup[];
}

function blank(s: string | null): boolean {
  return s == null || fold(s) === "";
}

function setYears(albums: AlbumRow[]): number[] {
  const years = albums.flatMap((a) => (a.year == null ? [] : [a.year]));
  return [...new Set(years)].sort((a, b) => a - b);
}

function makeGroup(albums: AlbumRow[], tier: TwinTier, reason: TwinReason): TwinGroup {
  const sorted = [...albums].sort((a, b) => a.id - b.id);
  const first = sorted[0];
  const artist = sorted.find((a) => !blank(a.album_artist))?.album_artist ?? null;
  const title = first.title ?? "";
  return {
    key: sorted.map((a) => a.id).join(","),
    tier,
    reason,
    albumIds: sorted.map((a) => a.id),
    title,
    artist,
    years: setYears(sorted),
    // The unit separator keeps "a" + "bc" apart from "ab" + "c" in the order.
    sortKey: `${fold(title)}\u001f${fold(artist ?? "")}\u001f${String(first.id).padStart(12, "0")}`,
  };
}

function namedGroup(members: AlbumRow[]): TwinGroup {
  return setYears(members).length > 1
    ? makeGroup(members, "possible", "yearsDiffer")
    : makeGroup(members, "twin", "same");
}

function groupsOfTitle(bucket: AlbumRow[]): TwinGroup[] {
  const named = new Map<string, AlbumRow[]>();
  const blanks: AlbumRow[] = [];
  for (const a of bucket) {
    if (blank(a.album_artist)) {
      blanks.push(a);
      continue;
    }
    const k = fold(a.album_artist as string);
    const list = named.get(k);
    if (list) list.push(a);
    else named.set(k, [a]);
  }
  if (named.size === 1) {
    const [only] = [...named.values()];
    const all = [...only, ...blanks];
    if (all.length < 2) return [];
    return [blanks.length > 0 ? makeGroup(all, "possible", "oneNoArtist") : namedGroup(all)];
  }
  const out: TwinGroup[] = [];
  for (const members of named.values()) if (members.length >= 2) out.push(namedGroup(members));
  if (blanks.length >= 2) out.push(makeGroup(blanks, "possible", "noArtist"));
  return out;
}

function pairKey(lo: number, hi: number): string {
  return `${lo}:${hi}`;
}

function isDismissed(group: TwinGroup, held: Set<string>): boolean {
  const ids = group.albumIds;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (!held.has(pairKey(ids[i], ids[j]))) return false;
    }
  }
  return true;
}

/** Finds the same-named album groups over the organization's albums. Pure and deterministic. */
export function findAlbumTwins(albums: AlbumRow[], dismissals: AlbumPair[]): TwinResult {
  const buckets = new Map<string, AlbumRow[]>();
  for (const a of albums) {
    if (a.kind !== "album" || a.title == null) continue;
    const k = fold(a.title);
    if (k === "") continue;
    const list = buckets.get(k);
    if (list) list.push(a);
    else buckets.set(k, [a]);
  }
  const held = new Set(dismissals.map((d) => pairKey(d.album_lo, d.album_hi)));
  const all = [...buckets.values()].flatMap(groupsOfTitle).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
  const groups: TwinGroup[] = [];
  const dismissed: TwinGroup[] = [];
  for (const g of all) (isDismissed(g, held) ? dismissed : groups).push(g);
  return { groups, dismissed };
}
