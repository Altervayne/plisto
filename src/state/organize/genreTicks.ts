/*
 * The draft behind an album's tick view, as pure functions. It holds only the ticks that differ from what
 * the tracks have, so a list is always read against the current library and a save can never put an older
 * one back. A genre typed but not yet in the vocabulary is keyed by a negative number until the save.
 */

// -- Type Imports --
import type { AlbumTrackRow, NewGenre, TrackGenreList } from "../../types";

/** A member as the draft reads it. */
export type Held = Pick<AlbumTrackRow, "track_id" | "genre_ids">;

/** A genre id, or a negative key naming a typed genre. */
export type GenreKey = number;

export interface TickDraft {
  albumId: number;
  tabs: GenreKey[];
  open: GenreKey;
  names: Readonly<Record<number, string>>;
  // Per track, the genres whose tick differs from what the track holds.
  picks: ReadonlyMap<number, ReadonlyMap<GenreKey, boolean>>;
  // The last row clicked, where a shift-click run starts.
  anchor: number | null;
  // The rows kept in view by the "without a genre" filter; null shows every row.
  only: ReadonlySet<number> | null;
}

/** The genres of the tracks with how many hold each, the most common first. */
export function tally(rows: readonly Held[]): { id: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const row of rows) for (const id of row.genre_ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
}

export function openTab(draft: TickDraft, key: GenreKey): TickDraft {
  const tabs = draft.tabs.includes(key) ? draft.tabs : [...draft.tabs, key];
  return { ...draft, tabs, open: key, anchor: null };
}

export function startDraft(albumId: number, rows: readonly Held[], open: GenreKey): TickDraft {
  const tabs = tally(rows).map((g) => g.id);
  const draft = { albumId, tabs, open, names: {}, picks: new Map(), anchor: null, only: null };
  return openTab(draft, open);
}

/** Opens a tab for a typed name with nothing ticked. */
export function addName(draft: TickDraft, name: string): TickDraft {
  const key = -(Object.keys(draft.names).length + 1);
  return openTab({ ...draft, names: { ...draft.names, [key]: name } }, key);
}

export const isTicked = (draft: TickDraft, row: Held, key: GenreKey = draft.open): boolean =>
  draft.picks.get(row.track_id)?.get(key) ?? row.genre_ids.includes(key);

/** What the track will hold: the genres it keeps in their order, then the added ones in tab order. */
export function genresAfter(draft: TickDraft, row: Held): GenreKey[] {
  const kept = row.genre_ids.filter((id) => isTicked(draft, row, id));
  const added = draft.tabs.filter((key) => !row.genre_ids.includes(key) && isTicked(draft, row, key));
  return [...kept, ...added];
}

export function setTicks(
  draft: TickDraft,
  rows: readonly Held[],
  trackIds: readonly number[],
  on: boolean,
  key: GenreKey = draft.open,
): TickDraft {
  const wanted = new Set(trackIds);
  const picks = new Map(draft.picks);
  for (const row of rows) {
    if (!wanted.has(row.track_id)) continue;
    const next = new Map(picks.get(row.track_id));
    if (on === row.genre_ids.includes(key)) next.delete(key);
    else next.set(key, on);
    if (next.size === 0) picks.delete(row.track_id);
    else picks.set(row.track_id, next);
  }
  return { ...draft, picks };
}

export const shownRows = <T extends Held>(draft: TickDraft, rows: readonly T[]): T[] =>
  rows.filter((r) => draft.only === null || draft.only.has(r.track_id));

/** Flips one row; with `shift`, the run of shown rows from the last click takes the clicked row's state. */
export function tickRow(draft: TickDraft, rows: readonly Held[], trackId: number, shift: boolean): TickDraft {
  const shown = shownRows(draft, rows);
  const at = shown.findIndex((r) => r.track_id === trackId);
  if (at < 0) return draft;
  const from = shift ? shown.findIndex((r) => r.track_id === draft.anchor) : -1;
  const run = from < 0 ? [shown[at]] : shown.slice(Math.min(from, at), Math.max(from, at) + 1);
  const next = setTicks(draft, rows, run.map((r) => r.track_id), !isTicked(draft, shown[at]));
  return { ...next, anchor: trackId };
}

export type TickState = boolean | "mixed";

export function tickState(draft: TickDraft, rows: readonly Held[]): TickState {
  const on = rows.filter((r) => isTicked(draft, r)).length;
  return on === 0 ? false : on === rows.length ? true : "mixed";
}

/** Ticks every listed row, or clears them when all are already ticked. */
export function toggleRows(draft: TickDraft, rows: readonly Held[], listed: readonly Held[]): TickDraft {
  return setTicks(draft, rows, listed.map((r) => r.track_id), tickState(draft, listed) !== true);
}

export const bareCount = (draft: TickDraft, rows: readonly Held[]): number =>
  rows.filter((r) => genresAfter(draft, r).length === 0).length;

/** Narrows to the rows without a genre, which then stay while they are ticked; a second call shows all. */
export function toggleBare(draft: TickDraft, rows: readonly Held[]): TickDraft {
  if (draft.only !== null) return { ...draft, only: null, anchor: null };
  const bare = rows.filter((r) => genresAfter(draft, r).length === 0).map((r) => r.track_id);
  return { ...draft, only: new Set(bare), anchor: null };
}

export const tabCount = (draft: TickDraft, rows: readonly Held[], key: GenreKey): number =>
  rows.filter((r) => isTicked(draft, r, key)).length;

export const tabChanged = (draft: TickDraft, rows: readonly Held[], key: GenreKey): boolean =>
  rows.some((r) => isTicked(draft, r, key) !== r.genre_ids.includes(key));

export const changedRows = <T extends Held>(draft: TickDraft, rows: readonly T[]): T[] =>
  rows.filter((r) => {
    const after = genresAfter(draft, r);
    return after.length !== r.genre_ids.length || after.some((id) => !r.genre_ids.includes(id));
  });

/** What a save writes: the changed tracks alone, and the typed names at least one of them holds. */
export function savePayload(
  draft: TickDraft,
  rows: readonly Held[],
): { tracks: TrackGenreList[]; newGenres: NewGenre[] } {
  const tracks = changedRows(draft, rows).map((r) => ({
    track_id: r.track_id,
    genre_ids: genresAfter(draft, r),
  }));
  const newGenres = draft.tabs
    .filter((key) => key < 0 && tracks.some((t) => t.genre_ids.includes(key)))
    .map((key) => ({ key, name: draft.names[key] }));
  return { tracks, newGenres };
}

/** Drops the tabs and ticks of genres that left the vocabulary. */
export function pruneGenres(draft: TickDraft, known: ReadonlySet<number>): TickDraft {
  const stays = (key: GenreKey) => key < 0 || known.has(key);
  const picks = new Map(
    [...draft.picks].map(([id, own]) => [id, new Map([...own].filter(([key]) => stays(key)))] as const),
  );
  const tabs = draft.tabs.filter(stays);
  return { ...draft, tabs, picks, open: stays(draft.open) ? draft.open : (tabs[0] ?? draft.open) };
}
