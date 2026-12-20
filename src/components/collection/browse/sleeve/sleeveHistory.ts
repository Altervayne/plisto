/*
 * The "Your history" rows on the back of a sleeve. The dates and the listen count come from the play
 * log; hearts and stars come from the member tracks already loaded. Pure, with the clock injected. An
 * album never played reads as one kind sentence over its added date, never as a table of zeros, and a
 * row with nothing to say is left out.
 */

// -- Utils Imports --
import { dayText, recentDayText } from "../../../../i18n/playedText";

// -- Type Imports --
import type { Translate } from "../../../../i18n";
import type { Locale } from "../../../../i18n/types";
import type { AlbumHistory } from "../../../../types";

/** One member track's heart and resolved stars, 0 for unrated. */
export interface MemberRating {
  favourite: boolean;
  stars: number;
}

export interface HistoryRow {
  key: "added" | "firstPlayed" | "played" | "hearts" | "stars" | "lastPlayed";
  label: string;
  value: string;
  icon?: "heart" | "star";
}

export interface SleeveHistoryView {
  /** The log holds no play of any member: the page shows the kind sentence. */
  never: boolean;
  rows: HistoryRow[];
}

export interface SleeveHistoryInput {
  /** Null while the log has not answered, or could not: only hearts and stars show. */
  history: AlbumHistory | null;
  /** The album's filing date, for an album whose tracks carry no added date. */
  filedAt: number;
  ratings: readonly MemberRating[];
  t: Translate;
  locale: Locale;
  nowMs: number;
}

/** The stars average of the rated members, to one decimal; null when none is rated. */
export function starsAverage(ratings: readonly MemberRating[]): number | null {
  const rated = ratings.filter((r) => r.stars > 0);
  if (rated.length === 0) return null;
  const sum = rated.reduce((total, r) => total + r.stars, 0);
  return Math.round((sum / rated.length) * 10) / 10;
}

/** The history rows in page order: added, first played, played, hearts, stars, last played. */
export function sleeveHistory(input: SleeveHistoryInput): SleeveHistoryView {
  const { history, filedAt, ratings, t, locale, nowMs } = input;
  const never = history != null && history.first_played_at == null && history.plays === 0;
  const rows: HistoryRow[] = [];

  if (history) {
    rows.push({ key: "added", label: t((d) => d.comfort.sleeve.added), value: dayText(locale, history.added_at ?? filedAt) });
    if (history.first_played_at != null) {
      rows.push({
        key: "firstPlayed",
        label: t((d) => d.comfort.sleeve.firstPlayed),
        value: dayText(locale, history.first_played_at),
      });
    }
    if (history.plays > 0) {
      rows.push({
        key: "played",
        label: t((d) => d.comfort.sleeve.played),
        value: t((d) => d.comfort.sleeve.playedTimes, { n: history.plays }),
      });
    }
  }

  const hearts = ratings.filter((r) => r.favourite).length;
  if (hearts > 0) {
    rows.push({
      key: "hearts",
      label: t((d) => d.comfort.sleeve.hearts),
      value: t((d) => d.comfort.sleeve.heartsOf, { n: hearts, m: ratings.length }),
      icon: "heart",
    });
  }
  const average = starsAverage(ratings);
  if (average != null) {
    rows.push({
      key: "stars",
      label: t((d) => d.comfort.sleeve.stars),
      value: t((d) => d.comfort.sleeve.starsAverage, { n: average }),
      icon: "star",
    });
  }

  if (history?.last_played_at != null) {
    rows.push({
      key: "lastPlayed",
      label: t((d) => d.comfort.sleeve.lastPlayed),
      value: recentDayText(locale, history.last_played_at, nowMs),
    });
  }
  return { never, rows };
}
