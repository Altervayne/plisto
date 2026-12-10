/*
 * The credits under the sleeve and the closing liner line: the plays figure, where the count starts, the
 * time listened, the albums played, then the line that explains the sleeve for this kind of year. Pure
 * over a translator, so each year's wording is tested apart from the layout.
 */

// -- State Imports --
import { dayMonth } from "../../../state/year/yearDates";
import type { ReviewPage } from "../../../state/year/reviewModel";

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { Locale } from "../../../i18n/types";

export interface Credits {
  big: string;
  lines: string[];
  fine: string;
  /** The liner line under the notes; null for a year with no plays. */
  liner: string | null;
}

/** The credits of a page. Lines with nothing behind them are left out. */
export function creditsOf(page: ReviewPage, t: Translate, locale: Locale): Credits {
  const lines: string[] = [];
  if (page.since) {
    const date = dayMonth(page.since.at, locale);
    lines.push(page.since.kind === "first" ? t((d) => d.year.page.sinceFirst, { date }) : t((d) => d.year.page.sinceReset, { date }));
  }
  if (page.listened) {
    const { unit, n, exact } = page.listened;
    lines.push(
      unit === "hours"
        ? t(exact ? (d) => d.year.page.hoursExact : (d) => d.year.page.hoursAbout, { n })
        : t(exact ? (d) => d.year.page.minutesExact : (d) => d.year.page.minutesAbout, { n }),
    );
  }
  if (page.albumsPlayed > 0) lines.push(t((d) => d.year.page.albumsPlayed, { n: page.albumsPlayed }));
  else if (page.state === "none" && page.albumsTotal > 0) {
    lines.push(t((d) => d.year.page.albumsInLibrary, { n: page.albumsTotal }));
  }

  if (page.state === "none") {
    return { big: t((d) => d.year.page.noPlays, { year: page.year }), lines, fine: t((d) => d.year.page.fineSealed), liner: null };
  }
  const date = page.since ? dayMonth(page.since.at, locale) : "";
  const liner =
    page.state === "first"
      ? t((d) => d.year.page.liner.first, { date })
      : page.state === "reset"
        ? t((d) => d.year.page.liner.reset, { date })
        : page.state === "thin"
          ? t((d) => d.year.page.liner.thin, { year: page.year })
          : t((d) => d.year.page.liner.full);
  return { big: t((d) => d.year.page.plays, { n: page.plays }), lines, fine: t((d) => d.year.page.fine), liner };
}
