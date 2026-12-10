/*
 * Browse my year's shelf input, read from a year's review: which records were played in the year, each
 * one's busiest month for the month grouping, and the quiet line under the focused record. Pure.
 */

// -- Utils Imports --
import { BROWSE_BYS } from "../../collection/browse/browseOrder";

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { BrowseBy, MonthPeak } from "../../collection/browse/browseOrder";
import type { YearReview } from "../../../types";

/** The groupings the year's shelf offers: its busiest month first, then the Collection's. */
export const YEAR_BROWSE_BYS: readonly BrowseBy[] = ["month", ...BROWSE_BYS];

export interface YearShelf {
  /** The records played in the year. */
  filter: ReadonlySet<number>;
  /** Per record, its busiest month and its plays then. */
  peaks: ReadonlyMap<number, MonthPeak>;
  /** Per record, its plays in the year. */
  plays: ReadonlyMap<number, number>;
}

/** The shelf input for a year's review. A record with no plays in the year is left out. */
export function yearShelf(review: YearReview): YearShelf {
  const played = review.albums.filter((a) => a.plays > 0);
  return {
    filter: new Set(played.map((a) => a.album_id)),
    peaks: new Map(played.map((a) => [a.album_id, { month: a.peak_month, plays: a.peak_month_plays }])),
    plays: new Map(played.map((a) => [a.album_id, a.plays])),
  };
}

/** "142 plays this year, 118 of them in March", or null for a record the year did not play. */
export function yearNote(shelf: YearShelf, albumId: number, t: Translate): string | null {
  const plays = shelf.plays.get(albumId);
  const peak = shelf.peaks.get(albumId);
  if (plays == null || peak == null) return null;
  const month = t((d) => d.year.browse.monthsLong[peak.month - 1] ?? "");
  if (plays > 1 && peak.plays >= plays) return t((d) => d.year.browse.noteAll, { n: plays, month });
  return t((d) => d.year.browse.note, { n: plays, m: peak.plays, month });
}
