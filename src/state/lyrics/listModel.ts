/*
 * The Lyrics workspace's list rules, framework-free: which entries a search, a chip and a held row leave
 * on show, the chip counts, and where Next and Previous step. A search narrows first; the chips filter
 * what the search left, and their counts are taken over that same search, so a chip never promises rows
 * the list would not show.
 */

// -- Utils Imports --
import { matchesTokens } from "../../lib/tokenMatch";

/** The lyrics kind a chip filters on. Word-timed lyrics count as synced. */
export type LyricsFilter = "none" | "plain" | "synced";

/** One list row: the track's display text, its folded search fields, and its lyrics kind. */
export interface LyricsEntry {
  id: number;
  title: string;
  artist: string | null;
  album: string | null;
  /** Title, artist and album, already folded for `matchesTokens`. */
  fields: string[];
  /** Null while the track's tags are not yet examined. */
  kind: LyricsFilter | null;
  /** The source file is off disk: the row is marked, and a save will be refused. */
  missing: boolean;
}

/** The chips in display order. */
export const LYRICS_FILTERS: readonly LyricsFilter[] = ["none", "plain", "synced"];

/** The entries a typed search leaves. No tokens leaves all of them. */
export function searchEntries(entries: readonly LyricsEntry[], tokens: readonly string[]): LyricsEntry[] {
  return tokens.length === 0 ? [...entries] : entries.filter((e) => matchesTokens(e.fields, tokens));
}

/** Whether the index has not yet examined every track: the chips are off until it has. */
export function isPreIndex(entries: readonly LyricsEntry[]): boolean {
  return entries.some((e) => e.kind == null);
}

/** How many of the searched entries each chip would show. */
export function chipCounts(searched: readonly LyricsEntry[]): Record<LyricsFilter, number> {
  const counts: Record<LyricsFilter, number> = { none: 0, plain: 0, synced: 0 };
  for (const e of searched) if (e.kind != null) counts[e.kind] += 1;
  return counts;
}

/**
 * How many tracks the No lyrics chip would show over the whole library, or null when the count cannot be
 * known yet: no tracks loaded, or the index has not examined every one. Takes each track's kind so Home
 * counts without building the workspace rows.
 */
export function noLyricsCount(kinds: readonly (LyricsFilter | null)[]): number | null {
  if (kinds.length === 0 || kinds.some((k) => k == null)) return null;
  return kinds.reduce<number>((n, k) => (k === "none" ? n + 1 : n), 0);
}

/**
 * The rows on show: the searched entries narrowed by the active chip. The held row, a track saved out of
 * the chip's kind, stays in its place until the selection moves. Before the index the chip has no effect.
 */
export function visibleEntries(
  searched: readonly LyricsEntry[],
  filter: LyricsFilter | null,
  heldId: number | null,
  preIndex: boolean,
): LyricsEntry[] {
  if (filter == null || preIndex) return [...searched];
  return searched.filter((e) => e.kind === filter || e.id === heldId);
}

/** The id one step from `fromId` in the shown rows, clamped at the ends; null when the list is empty. */
export function stepId(rows: readonly LyricsEntry[], fromId: number | null, step: number): number | null {
  if (rows.length === 0) return null;
  const at = rows.findIndex((e) => e.id === fromId);
  if (at < 0) return rows[step < 0 ? rows.length - 1 : 0].id;
  return rows[Math.min(Math.max(at + step, 0), rows.length - 1)].id;
}
