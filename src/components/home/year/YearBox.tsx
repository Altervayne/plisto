// -- Framework Imports --
import { useMemo } from "react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { YearSleeve } from "../../year/YearSleeve";

// -- Hook Imports --
import { useGoToYear } from "../../year/entry/useGoToYear";

// -- State Imports --
import { reviewPage } from "../../../state/year/reviewModel";
import { useMonthPalettes } from "../../../state/year/useMonthPalettes";
import { useYearLookups } from "../../../state/year/useYearLookups";
import { useYearList, useYearReview } from "../../../state/year/useYearReview";
import { dayMonth } from "../../../state/year/yearDates";
import { yearNow } from "../../../state/year/yearClock";
import { doorModel } from "../../../state/year/yearWindow";

// -- Utils Imports --
import { formatClockTime, formatTotalLength } from "../../../lib/format";

// -- Type Imports --
import type { HomeBoxProps } from "../boxRegistry";
import type { MonthBar } from "../../../state/year/reviewModel";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Style Imports --
import home from "../HomeBox.module.css";
import styles from "./YearBox.module.css";

/** The sleeve's edge in the box, by footprint; the 3x2 gives its extra width to a larger sleeve. */
const SLEEVE_SIZE = { wide: 260, base: 200 };

const NO_MONTHS: MonthBar[] = Array.from({ length: 12 }, () => ({ plays: 0, albumId: null }));

/**
 * The Home box for the year look-back: the newest year with plays as a sleeve, with its headline, a line
 * or two of what stood out, and the way into its page. A year with no plays shows the sealed sleeve and
 * says so. Put away removes the box like any Arrange removal.
 */
export function YearBox({ onNavigate, box, remove }: HomeBoxProps) {
  const wide = box.size === "3x2";
  const sleeveSize = wide ? SLEEVE_SIZE.wide : SLEEVE_SIZE.base;
  const t = useT();
  const locale = useLocale();
  const list = useYearList();
  const lookups = useYearLookups();
  const goToYear = useGoToYear(onNavigate);
  const year = list ? doorModel(list, yearNow()).target : null;
  const { review } = useYearReview(year ?? yearNow().getFullYear());

  const page = useMemo(() => (review ? reviewPage(review, Math.floor(yearNow().getTime() / 1000)) : null), [review]);
  const months = page?.months ?? NO_MONTHS;
  const palettes = useMonthPalettes(months.map((m) => m.albumId));
  const shownYear = year ?? review?.year ?? yearNow().getFullYear();

  const sealed = page?.state === "none";
  const headline = !page
    ? ""
    : sealed
      ? t((d) => d.year.box.sealedHeadline, { year: shownYear })
      : page.since
        ? t((d) => d.year.box.headlineSince, { plays: t((d) => d.year.page.plays, { n: page.plays }), date: dayMonth(page.since.at, locale) })
        : t((d) => d.year.page.plays, { n: page.plays });

  const lines: string[] = [];
  if (page && !sealed) {
    for (const note of page.notes) {
      if (note.kind === "topAlbum") {
        const title = lookups.album(note.albumId)?.title;
        if (title) lines.push(t((d) => d.year.box.topAlbum, { album: title }));
      } else if (note.kind === "longestNight" && note.run === "own") {
        lines.push(t((d) => d.year.box.longestNight, { time: formatClockTime(note.endAt) }));
      } else if (note.kind === "marathon" && !page.notes.some((n) => n.kind === "longestNight" && n.run === "own")) {
        // A night cut from a longer run did not end at its clip's edge, so the run's length stands in for it.
        lines.push(t((d) => d.year.box.marathon, { length: formatTotalLength(note.endAt - note.startAt, t) }));
      }
    }
  } else if (sealed) {
    lines.push(t((d) => d.year.page.fineSealed));
  }

  return (
    <div className={`${styles.box} ${wide ? styles.wide : ""}`}>
      <div className={styles.main}>
        <div className={styles.sleeve} style={{ paddingRight: sleeveSize * 0.2 }}>
          <YearSleeve months={months} year={shownYear} size={sleeveSize} palettes={palettes} sealed={sealed} />
        </div>
        <div className={styles.text}>
          <span className={home.label}>{t((d) => d.year.box.kicker, { year: shownYear })}</span>
          <p className={styles.headline}>{headline}</p>
          {lines.map((line) => (
            <p key={line} className={styles.line}>
              {line}
            </p>
          ))}
        </div>
      </div>
      <div className={styles.actions}>
        <PrimaryButton onClick={() => goToYear(shownYear)}>{t((d) => d.year.box.open)}</PrimaryButton>
        <QuietButton onClick={remove}>{t((d) => d.year.box.putAway)}</QuietButton>
      </div>
    </div>
  );
}
