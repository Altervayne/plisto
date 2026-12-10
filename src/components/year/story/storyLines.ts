/*
 * The words of each story step: the kicker, the poster-scale statement, the line under it and the exact
 * figure in small type. The line follows the data (a runaway favourite reads differently from a close
 * race); the choice of variant lives in storyVariants.
 */

// -- Utils Imports --
import { formatClockTime, formatTotalLength } from "../../../lib/format";

// -- Local Imports --
import { addedVariant, clockVariant, heartsVariant, leadingDecades, recentDecade, topAlbumVariant } from "./storyVariants";

// -- State Imports --
import { dayMonth, localDayLabel, weekdayDayMonth } from "../../../state/year/yearDates";

// -- Type Imports --
import type { NoteContext } from "../review/noteText";
import type { DecadeRow, StepKind, StepSpec } from "./storySteps";
import type { Translate } from "../../../i18n";
import type { Locale } from "../../../i18n/types";
import type { AlbumRow, TrackRow } from "../../../types";

/** A step's words. `count` animates the number inside `big` when the step arrives. */
export interface StepView {
  key: StepKind;
  kicker: string;
  big: string;
  count: { to: number; render: (n: number) => string } | null;
  line: string;
  data: string | null;
}

const DATE_TAGS: Record<Locale, string> = { en: "en-GB", fr: "fr-FR" };

// ---- Words ----

function trackTitle(track: TrackRow | undefined, t: Translate): string {
  return track ? (track.title_edit ?? track.raw_title ?? track.filename) : t((d) => d.albums.untitled);
}

function albumTitle(album: AlbumRow | undefined, t: Translate): string {
  return album?.title ?? t((d) => d.albums.untitled);
}

/** "Artist, 2023", or whichever half is known; null when neither is. */
function artistYear(album: AlbumRow | undefined): string | null {
  const parts = [album?.album_artist, album?.year != null ? String(album.year) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** An hour of day as "23:00". */
export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

function monthName(index: number, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_TAGS[locale], { month: "long" }).format(new Date(2001, index, 1));
}

/** The decades chart's row label: "2020s", or the folded rest. */
export function decadeName(row: DecadeRow, t: Translate): string {
  return row.decade == null ? t((d) => d.year.story.decades.other) : t((d) => d.year.story.decades.name, { decade: row.decade });
}


/** Resolves one step into its words. `year` names the story's year. */
export function describeStep(spec: StepSpec, year: number, ctx: NoteContext): StepView {
  const { t, locale } = ctx;
  switch (spec.kind) {
    case "opening": {
      const date = dayMonth(spec.since.at, locale);
      const line =
        spec.since.kind === "first"
          ? t((d) => d.year.story.opening.lineFirst, { date })
          : spec.since.kind === "reset"
            ? t((d) => d.year.story.opening.lineReset, { date })
            : t((d) => d.year.story.opening.lineYear);
      const render = (n: number) => t((d) => d.year.story.opening.big, { n });
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.title, { year }),
        big: render(spec.plays),
        count: { to: spec.plays, render },
        line,
        data: t((d) => d.year.story.opening.data, { from: date, to: dayMonth(spec.to, locale), year }),
      };
    }
    case "months": {
      const peakPlays = spec.plays[spec.peak] ?? 0;
      const month = monthName(spec.peak, locale);
      const line =
        spec.quiet != null
          ? t((d) => d.year.story.months.lineQuiet, {
              n: peakPlays,
              month,
              quiet: monthName(spec.quiet as number, locale),
              q: spec.plays[spec.quiet as number],
            })
          : t((d) => d.year.story.months.lineLone, { n: peakPlays, month });
      const week = spec.week;
      const data = week
        ? t((d) => d.year.story.months.week, {
            n: week.plays,
            from: localDayLabel(week.start, locale),
            to: localDayLabel(weekEnd(week.start), locale),
          })
        : null;
      return { key: spec.kind, kicker: t((d) => d.year.story.months.kicker), big: t((d) => d.year.story.months.big, { month }), count: null, line, data };
    }
    case "clock": {
      const variant = clockVariant(spec.peak, spec.lateShare);
      const line =
        variant === "late"
          ? t((d) => d.year.story.clock.lineLate, { pct: Math.round(spec.lateShare * 100) })
          : variant === "early"
            ? t((d) => d.year.story.clock.lineEarly)
            : variant === "evening"
              ? t((d) => d.year.story.clock.lineEvening)
              : t((d) => d.year.story.clock.lineDay);
      const quiet = spec.quiet;
      const data =
        quiet == null
          ? null
          : spec.hours[quiet] === 0
            ? t((d) => d.year.story.clock.quietNone, { hour: hourLabel(quiet) })
            : t((d) => d.year.story.clock.quietSome, { n: spec.hours[quiet], hour: hourLabel(quiet) });
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.clock.kicker),
        big: t((d) => d.year.story.clock.big, { hour: hourLabel(spec.peak) }),
        count: null,
        line,
        data,
      };
    }
    case "decades": {
      const lead = leadingDecades(spec.rows);
      const top = lead?.top ?? spec.rows[0];
      const decade = decadeName(top, t);
      const second = lead?.second ? decadeName(lead.second, t) : null;
      const recent = top.decade != null && recentDecade(top.decade, year);
      const vars = { pct: top.percent, decade, second: second ?? "" };
      const line = second
        ? recent
          ? t((d) => d.year.story.decades.lineRecent, vars)
          : t((d) => d.year.story.decades.lineVintage, vars)
        : t((d) => d.year.story.decades.lineAlone, vars);
      const data =
        spec.untaggedPercent > 0
          ? t((d) => d.year.story.decades.dataUntagged, { pct: spec.untaggedPercent })
          : t((d) => d.year.story.decades.data);
      return { key: spec.kind, kicker: t((d) => d.year.story.decades.kicker), big: t((d) => d.year.story.decades.big, { decade }), count: null, line, data };
    }
    case "topAlbum": {
      const album = ctx.album(spec.albumId);
      const variant = topAlbumVariant(spec.share, spec.plays, spec.runnerUp);
      const line =
        variant === "furniture"
          ? t((d) => d.year.story.topAlbum.lineFurniture, { n: spec.plays })
          : variant === "race"
            ? t((d) => d.year.story.topAlbum.lineRace, { n: spec.plays, r: spec.runnerUp })
            : t((d) => d.year.story.topAlbum.linePlain, { n: spec.plays });
      const members =
        spec.minMemberPlays >= 2
          ? t((d) => d.year.story.topAlbum.dataEach, { tracks: spec.members, min: spec.minMemberPlays })
          : spec.minMemberPlays === 1
            ? t((d) => d.year.story.topAlbum.dataOnce, { tracks: spec.members })
            : null;
      const data = [artistYear(album), members].filter(Boolean).join(". ") || null;
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.topAlbum.kicker),
        big: t((d) => d.year.story.topAlbum.big, { title: albumTitle(album, t) }),
        count: null,
        line,
        data,
      };
    }
    case "onRepeat": {
      const track = ctx.track(spec.trackId);
      const albumId = spec.albumId ?? ctx.trackAlbumId(spec.trackId);
      const album = albumId != null ? ctx.album(albumId) : undefined;
      const line =
        spec.bestDayPlays >= 2
          ? t((d) => d.year.story.onRepeat.lineDay, { n: spec.bestDayPlays, date: localDayLabel(spec.bestDay, locale) })
          : t((d) => d.year.story.onRepeat.lineSpread);
      const data = [track?.artist_edit ?? track?.raw_artist, album?.title].filter(Boolean).join(", ") || null;
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.onRepeat.kicker),
        big: t((d) => d.year.story.onRepeat.big, { n: spec.plays, title: trackTitle(track, t) }),
        count: null,
        line,
        data,
      };
    }
    case "longestNight": {
      const length = formatTotalLength(spec.endAt - spec.startAt, t);
      const album = spec.albumId != null ? ctx.album(spec.albumId) : undefined;
      const when = {
        day: weekdayDayMonth(spec.startAt, locale),
        from: formatClockTime(spec.startAt),
        to: formatClockTime(spec.endAt),
      };
      const line = album
        ? t((d) => d.year.story.night.lineAlbum, { ...when, album: albumTitle(album, t) })
        : t((d) => d.year.story.night.lineBare, when);
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.night.kicker),
        big: spec.estimated ? t((d) => d.year.story.night.bigAbout, { length }) : t((d) => d.year.story.night.big, { length }),
        count: null,
        line,
        data: t((d) => d.year.story.night.data, { n: spec.tracks }),
      };
    }
    case "hearts": {
      const variant = heartsVariant(spec.stars);
      const five = spec.stars[4] ?? 0;
      const withHearts = spec.hearts > 0;
      const line = withHearts
        ? variant === "generous"
          ? t((d) => d.year.story.hearts.lineGenerous, { n: five })
          : variant === "strict"
            ? t((d) => d.year.story.hearts.lineStrict, { n: spec.rated })
            : t((d) => d.year.story.hearts.lineHeartsOnly)
        : variant === "generous"
          ? t((d) => d.year.story.hearts.lineRatedGenerous, { n: five })
          : t((d) => d.year.story.hearts.lineRatedStrict, { n: five });
      const render = withHearts
        ? (n: number) => t((d) => d.year.story.hearts.bigHearts, { n })
        : (n: number) => t((d) => d.year.story.hearts.bigRated, { n });
      const to = withHearts ? spec.hearts : spec.rated;
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.hearts.kicker),
        big: render(to),
        count: { to, render },
        line,
        data: withHearts && spec.rated > 0 ? t((d) => d.year.story.hearts.dataRated, { n: spec.rated }) : t((d) => d.year.story.hearts.data),
      };
    }
    case "firstAdded": {
      const album = ctx.album(spec.albumId);
      const variant = addedVariant(spec.albumsAdded, spec.sameDay);
      const line =
        variant === "only"
          ? t((d) => d.year.story.added.lineOnly)
          : variant === "allOneDay"
            ? t((d) => d.year.story.added.lineAllOneDay, { n: spec.albumsAdded })
            : t((d) => d.year.story.added.lineFirst, { n: spec.albumsAdded - 1 });
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.added.kicker),
        big: t((d) => d.year.story.added.big, { title: albumTitle(album, t), date: dayMonth(spec.createdAt, locale) }),
        count: null,
        line,
        data: artistYear(album),
      };
    }
    case "rediscovered": {
      const album = ctx.album(spec.albumId);
      const month = monthName(new Date(spec.backAt * 1000).getMonth(), locale);
      const line =
        spec.monthPlays > 0
          ? t((d) => d.year.story.rediscovered.line, { n: spec.gapMonths, p: spec.monthPlays, month })
          : t((d) => d.year.story.rediscovered.lineBare, { n: spec.gapMonths, date: dayMonth(spec.backAt, locale) });
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.rediscovered.kicker),
        big: t((d) => d.year.story.rediscovered.big, { title: albumTitle(album, t) }),
        count: null,
        line,
        data: artistYear(album),
      };
    }
    case "visualizer": {
      const family = ctx.visualizerFamilyName(spec.visualizerKind);
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.visualizer.kicker),
        big: t((d) => d.year.story.visualizer.big, { name: ctx.visualizerName(spec.visualizerKind) }),
        count: null,
        line: family
          ? t((d) => d.year.story.visualizer.lineFamily, { n: spec.plays, family })
          : t((d) => d.year.story.visualizer.line, { n: spec.plays }),
        data: t((d) => d.year.story.visualizer.data, { time: formatTotalLength(spec.secs, t) }),
      };
    }
    case "karaoke":
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.karaoke.kicker),
        big: t((d) => d.year.story.karaoke.big, { n: spec.tracks }),
        count: null,
        line: t((d) => d.year.story.karaoke.line, { n: spec.plays }),
        data: t((d) => d.year.story.karaoke.data, { time: formatTotalLength(spec.secs, t) }),
      };
    case "library": {
      const left = spec.total - spec.played;
      return {
        key: spec.kind,
        kicker: t((d) => d.year.story.library.kicker),
        big: t((d) => d.year.story.library.big, { played: spec.played, total: spec.total }),
        count: null,
        line: left > 0 ? t((d) => d.year.story.library.lineLeft, { n: left }) : t((d) => d.year.story.library.lineAll),
        data: null,
      };
    }
  }
}

/** The Sunday that closes a week starting on `start`. */
function weekEnd(start: { year: number; month: number; day: number }): { year: number; month: number; day: number } {
  const end = new Date(start.year, start.month - 1, start.day + 6);
  return { year: end.getFullYear(), month: end.getMonth() + 1, day: end.getDate() };
}
