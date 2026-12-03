/*
 * The grid's column model, in one place so the header and the rows render from the same source.
 * Plain data plus the derived TanStack column defs; no JSX lives here. Widths drive a single CSS
 * grid template shared by the header and every row, so columns line up without a table element.
 */

// -- Library Imports --
import type { ColumnDef, FilterFn, Row, SortingFn } from "@tanstack/react-table";

// -- Utils Imports --
import { formatDuration, formatRelativeTime, formatShortDate } from "../../lib/format";
import { searchFold } from "../../lib/fold";
import { matchesTokens, searchTokens } from "../../lib/tokenMatch";
import { EMPTY_HISTORY, EMPTY_INDEX } from "./trackFacets";
import { resolveTrackAlbum, resolveTrackYear } from "./trackAlbum";
import { resolveRating } from "../../lib/ratings/resolveRating";

// -- Type Imports --
import type { AlbumRow, HistoryStat, TrackRow } from "../../types";
import type { GridSort } from "../../state/store";
import type { Locale } from "../../i18n/types";

/** The ink weight a cell carries: the one title anchor, the secondary tags, or quiet meta. */
export type CellInk = "primary" | "secondary" | "meta";

/** How a column's text sits horizontally. Numerics align right so digits stack. */
export type CellAlign = "left" | "right";

/** The visible columns, by row key. Doubles as the key into the localized header labels. The two
 *  play-log columns carry no `tracks` field of their own; they resolve off the History stat index. */
export type TrackColumnId =
  | "raw_track_no"
  | "raw_title"
  | "raw_artist"
  | "raw_album"
  | "raw_year"
  | "duration_secs"
  | "ext"
  | "filename"
  | "last_played"
  | "plays"
  | "rating"
  | "favourite_at"
  | "added_at";

/** One visible column: its row key, track width, and how its cell reads. Labels live in the dict. */
export interface TrackColumn {
  id: TrackColumnId;
  /** Fixed track width in px for meta and numeric columns; null lets a text column flex. */
  width: number | null;
  /** Flex weight when width is null, so title claims more room than artist or album. */
  grow: number;
  align: CellAlign;
  ink: CellInk;
  /** The lead gutter that carries only the hover play triangle: no value, no header label, no sort. */
  affordance?: boolean;
  /** The lone mono cell marks the raw source filename. */
  mono?: boolean;
  /** Digits that stack down the column align via tabular-nums. */
  tabular?: boolean;
  /** The format tag reads as an uppercase micro-label, not a chip and not mono. */
  upper?: boolean;
  /** Turns a raw value into its display string; a plain value falls through to a dash for null. */
  format?: (value: TrackRow[keyof TrackRow], locale: Locale) => string;
  /** A cell drawn by its own component rather than as text. */
  cell?: "rating";
  /** Rows with no value sort after the rest in both directions. */
  nullsLast?: boolean;
  /** Whether the global search reaches this column. Only the text tags and filename do. */
  searchable?: boolean;
  /**
   * Pulls the effective value from the whole row: `edit ?? raw` for the plain edited columns, the
   * album-join resolve for album and year (which inherit the filed album's field), or the play-log
   * stat for the History columns. Absent columns read their plain `id` field. The cell, the sort, and
   * the search all read through this, so the grid shows and acts on the resolved value, not the raw tag.
   */
  resolve?: (
    track: TrackRow,
    index: Map<number, AlbumRow>,
    history: Map<number, HistoryStat>,
  ) => TrackRow[keyof TrackRow];
}

/** The star column: its cell draws the stars, and it sorts on the resolved stars, 0 for unrated. */
const RATING_COLUMN: TrackColumn = {
  id: "rating",
  width: 96,
  grow: 0,
  align: "left",
  ink: "meta",
  cell: "rating",
  resolve: (t) => resolveRating(t).stars,
};

/** Left-to-right column order for the default row. Album artist, disc, and genre live in the peek. */
export const trackColumns: TrackColumn[] = [
  { id: "raw_track_no", width: 52, grow: 0, align: "right", ink: "meta", tabular: true },
  {
    id: "raw_title",
    width: null,
    grow: 2,
    align: "left",
    ink: "primary",
    searchable: true,
    resolve: (t) => t.title_edit ?? t.raw_title,
  },
  {
    id: "raw_artist",
    width: null,
    grow: 1.4,
    align: "left",
    ink: "secondary",
    searchable: true,
    resolve: (t) => t.artist_edit ?? t.raw_artist,
  },
  {
    id: "raw_album",
    width: null,
    grow: 1.4,
    align: "left",
    ink: "secondary",
    searchable: true,
    resolve: (t, index) => resolveTrackAlbum(t, index),
  },
  {
    id: "raw_year",
    width: 60,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    resolve: (t, index) => resolveTrackYear(t, index),
  },
  RATING_COLUMN,
  {
    id: "duration_secs",
    width: 72,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    format: (value) => formatDuration(value as number | null),
  },
  { id: "ext", width: 78, grow: 0, align: "left", ink: "meta", upper: true },
  { id: "filename", width: null, grow: 1.6, align: "left", ink: "meta", mono: true, searchable: true },
];

/**
 * The flat collection row for All Tracks: a metadata surface across the whole library. The lead cell is
 * the play affordance alone - a raw track number reads as noise across a cross-album list, so it is gone,
 * as are the source-file columns (filename, format), which belong to the file browser and the peek.
 */
export const collectionColumns: TrackColumn[] = [
  { id: "raw_track_no", width: 44, grow: 0, align: "right", ink: "meta", affordance: true },
  {
    id: "raw_title",
    width: null,
    grow: 2,
    align: "left",
    ink: "primary",
    searchable: true,
    resolve: (t) => t.title_edit ?? t.raw_title,
  },
  {
    id: "raw_artist",
    width: null,
    grow: 1.4,
    align: "left",
    ink: "secondary",
    searchable: true,
    resolve: (t) => t.artist_edit ?? t.raw_artist,
  },
  {
    id: "raw_album",
    width: null,
    grow: 1.4,
    align: "left",
    ink: "secondary",
    searchable: true,
    resolve: (t, index) => resolveTrackAlbum(t, index),
  },
  {
    id: "raw_year",
    width: 60,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    resolve: (t, index) => resolveTrackYear(t, index),
  },
  RATING_COLUMN,
  {
    id: "duration_secs",
    width: 72,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    format: (value) => formatDuration(value as number | null),
  },
];

// The History rows reuse the collection's title/artist/album/duration, dropping the year so the
// trailing play-log column is the row's one right-most meta beside length. Album still joins through
// the index, so a History caller must pass the real albumIndex.
const historyBaseColumns: TrackColumn[] = collectionColumns.filter((col) => col.id !== "raw_year");

/** The recently-played row: the shared base plus a trailing relative-age cell. The cell sorts on the
 *  raw last-play timestamp (so newest-first is a real numeric sort) and shows the age string. */
export const historyRecentColumns: TrackColumn[] = [
  ...historyBaseColumns,
  {
    id: "last_played",
    width: 100,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    resolve: (t, _index, history) => history.get(t.id)?.lastPlayedAt ?? null,
    format: (value) => (value == null ? "-" : formatRelativeTime(value as number)),
  },
];

/** The most-played row: the shared base plus a trailing raw play-count cell. The integer sorts and
 *  renders directly, so it carries no format. */
export const historyMostColumns: TrackColumn[] = [
  ...historyBaseColumns,
  {
    id: "plays",
    width: 72,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    resolve: (t, _index, history) => history.get(t.id)?.playCount ?? null,
  },
];

/** The Favourites list row: title and artist, when the heart was set, the stars, then the length. The
 *  heart stamp sorts on the raw time and shows a short local date. */
export const favouriteColumns: TrackColumn[] = [
  ...collectionColumns.filter((col) => col.id === "raw_track_no" || col.id === "raw_title" || col.id === "raw_artist"),
  {
    id: "favourite_at",
    width: 120,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    resolve: (t) => t.favourite_at ?? null,
    format: (value, locale) => (value == null ? "-" : formatShortDate(value as number, locale)),
  },
  ...collectionColumns.filter((col) => col.id === "rating" || col.id === "duration_secs"),
];

/** The All Tracks row: the collection columns with the date a track joined the library before its length.
 *  A track with no date shows a dash and sorts last either way. */
export const allTracksColumns: TrackColumn[] = [
  ...collectionColumns.filter((col) => col.id !== "duration_secs"),
  {
    id: "added_at",
    width: 120,
    grow: 0,
    align: "right",
    ink: "meta",
    tabular: true,
    nullsLast: true,
    resolve: (t) => t.added_at ?? null,
    format: (value, locale) => (value == null ? "-" : formatShortDate(value as number, locale)),
  },
  ...collectionColumns.filter((col) => col.id === "duration_secs"),
];

/** The shared `grid-template-columns` value: fixed px for meta, `fr` weights for flexing text. */
export function gridTemplate(columns: TrackColumn[] = trackColumns): string {
  return columns
    .map((col) => (col.width == null ? `minmax(0, ${col.grow}fr)` : `${col.width}px`))
    .join(" ");
}

/** The search as the filter holds it for one pass: the folded tokens and each row's verdict so far. */
interface ResolvedSearch {
  tokens: string[];
  verdicts: WeakMap<Row<TrackRow>, boolean>;
}

/** A row's searchable text, folded: every searchable column's resolved value, plus the filename. */
function rowSearchFields(row: Row<TrackRow>): string[] {
  const fields: string[] = [];
  for (const cell of row.getAllCells()) {
    if (!cell.column.getCanGlobalFilter()) continue;
    const value = row.getValue(cell.column.id);
    if (value != null) fields.push(searchFold(String(value)));
  }
  fields.push(searchFold(row.original.filename));
  return fields;
}

/**
 * Case- and accent-insensitive search: a row passes when every query token sits in one of its
 * searchable fields, the same rule the quick finder counts by. The table asks once per column, but the
 * verdict is the row's, so it is worked out once and reused. The query folds once per change through
 * resolveFilterValue.
 */
export const trackGlobalFilter: FilterFn<TrackRow> = (row, _columnId, search: ResolvedSearch) => {
  const known = search.verdicts.get(row);
  if (known !== undefined) return known;
  const verdict = matchesTokens(rowSearchFields(row), search.tokens);
  search.verdicts.set(row, verdict);
  return verdict;
};
trackGlobalFilter.resolveFilterValue = (value): ResolvedSearch => ({
  tokens: searchTokens(String(value)),
  verdicts: new WeakMap(),
});

/**
 * Orders by stars with unrated rows last in both directions. The table flips a comparison for a
 * descending sort, so the unrated side is pre-flipped to land last either way; ties return 0 and keep
 * the rows in their incoming order.
 */
export function unratedLast(desc: boolean): SortingFn<TrackRow> {
  return (a, b, id) => {
    const x = a.getValue<number>(id);
    const y = b.getValue<number>(id);
    if (x === y) return 0;
    if (x === 0) return desc ? -1 : 1;
    if (y === 0) return desc ? 1 : -1;
    return x < y ? -1 : 1;
  };
}

/**
 * Orders by a nullable number with null rows last in both directions. The table flips a comparison for a
 * descending sort, so the null side is pre-flipped to land last either way.
 */
export function nullsLast(desc: boolean): SortingFn<TrackRow> {
  return (a, b, id) => {
    const x = a.getValue<number | null>(id);
    const y = b.getValue<number | null>(id);
    if (x === y) return 0;
    if (x == null) return desc ? -1 : 1;
    if (y == null) return desc ? 1 : -1;
    return x < y ? -1 : 1;
  };
}

/**
 * Derives the TanStack column defs from the visible columns: sorting on all, search on the text tags. The
 * album index and the play-log index are both closed into each resolver's accessor, so sort and search
 * read the joined value the cell shows; empty indexes keep the loose edit-over-raw for a plain browser
 * and leave the play-log columns reading nothing, which History alone ever supplies.
 */
export function toColumnDefs(
  columns: TrackColumn[] = trackColumns,
  index: Map<number, AlbumRow> = EMPTY_INDEX,
  history: Map<number, HistoryStat> = EMPTY_HISTORY,
  sort: GridSort = [],
): ColumnDef<TrackRow>[] {
  // The rating comparator depends on the direction, so it is rebuilt from the live sort. A first click
  // sorts descending, five stars first.
  const ratingTerm = sort.find((term) => term.id === "rating");
  const ratingSort = { sortDescFirst: true, sortingFn: unratedLast(ratingTerm?.desc ?? true) };
  return columns.map((col) => {
    // The id stays the stable column key and the header's dict lookup; only the accessor differs. A
    // resolved column reads its effective value so sort and search match the cell, while a plain column
    // keeps its raw field key. The lead affordance carries no value, so it is neither sortable nor
    // searchable.
    const shared = {
      id: col.id,
      header: col.id,
      enableSorting: !col.affordance,
      enableGlobalFilter: !col.affordance && (col.searchable ?? false),
    };
    const term = sort.find((s) => s.id === col.id);
    const sorting = col.cell === "rating"
      ? ratingSort
      : col.nullsLast
        ? { sortDescFirst: true, sortingFn: nullsLast(term?.desc ?? true) }
        : {};
    const resolve = col.resolve;
    return resolve
      ? { ...shared, ...sorting, accessorFn: (track: TrackRow) => resolve(track, index, history) }
      : { ...shared, ...sorting, accessorKey: col.id as keyof TrackRow };
  });
}
