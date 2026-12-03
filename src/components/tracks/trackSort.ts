/*
 * Card mode's sort model: the fields the card wall can sort on, each mapped to the list column that
 * carries the same value. Both modes drive one GridSort, so a sort chosen on the cards reads back on
 * the list header and the reverse. Pure data, no React and no store, so the control and the tests read
 * one source.
 */

// -- Type Imports --
import type { TrackColumn, TrackColumnId } from "./trackColumns";
import type { GridSort } from "../../state/store";

/** The sortable fields offered in card mode, in menu order. */
export type SortField = "title" | "artist" | "album" | "year" | "duration" | "rating" | "added";

/** The fields in menu order. */
export const SORT_FIELDS: SortField[] = ["title", "artist", "album", "year", "duration", "rating", "added"];

/** Fields only some grids carry a column for; the rest are offered everywhere. */
const COLUMN_BOUND: SortField[] = ["added"];

/** The fields a grid offers: every field, less the column-bound ones its columns lack. */
export function sortFieldsFor(columns: readonly TrackColumn[]): SortField[] {
  const ids = new Set<string>(columns.map((col) => col.id));
  return SORT_FIELDS.filter((field) => !COLUMN_BOUND.includes(field) || ids.has(SORT_COLUMN[field]));
}

/** Each field's list column id, so a card sort and a header sort share one GridSort. */
export const SORT_COLUMN: Record<SortField, TrackColumnId> = {
  title: "raw_title",
  artist: "raw_artist",
  album: "raw_album",
  year: "raw_year",
  duration: "duration_secs",
  rating: "rating",
  added: "added_at",
};

const FIELD_BY_COLUMN = new Map<string, SortField>(
  SORT_FIELDS.map((field) => [SORT_COLUMN[field], field]),
);

/** The active card field and direction read from the shared sort: its first term, when that term maps
 *  to a card field. Null when unsorted or sorted on a column cards do not offer. */
export function activeSort(sort: GridSort): { field: SortField; desc: boolean } | null {
  const term = sort[0];
  if (!term) return null;
  const field = FIELD_BY_COLUMN.get(term.id);
  return field ? { field, desc: term.desc } : null;
}

/** The GridSort for a field and direction: a single term on that field's column. */
export function applySort(field: SortField, desc: boolean): GridSort {
  return [{ id: SORT_COLUMN[field], desc }];
}

/**
 * The GridSort for picking a field in the card menu, or null when it is already the active field. A
 * pick keeps the current direction; with nothing sorted it lands ascending, except Rating and Added, which start
 * best and newest first like their column headers.
 */
export function pickSort(sort: GridSort, field: SortField): GridSort | null {
  const current = activeSort(sort);
  if (current?.field === field) return null;
  return applySort(field, field === "rating" || field === "added" ? true : (current?.desc ?? false));
}
