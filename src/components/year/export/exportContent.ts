/*
 * The words and figures of the year image, resolved once from the review: the title block, each item's
 * label, name, figure and short line, and the data its chart draws. The liner-note items reuse the page's
 * own wording, so the image and the page say the same thing. Pure over an injected context.
 */

// -- Utils Imports --
import { formatCount } from "../../../lib/format";
import { describeNote } from "../review/noteText";

// -- Type Imports --
import type { Dict } from "../../../i18n/en";
import type { ExportItem } from "./exportChoices";
import type { NoteContext } from "../review/noteText";
import type { NoteSpec, ReviewPage } from "../../../state/year/reviewModel";
import type { YearReview } from "../../../types";

/** Separates the parts of a sub line, as the Home boxes do. */
const DOT = " \u00b7 ";

/** The decades shown at most. */
const MAX_DECADES = 5;

/** One item as the layouts draw it. Every layout picks the fields it has room for. */
export interface ExportEntry {
  label: string;
  what: string;
  /** The figure on the right of a list row. */
  right: string | null;
  /** The short line under a tile's name or figure. */
  sub: string | null;
  /** The large figure of a figure tile. */
  figure: string | null;
  /** The album whose cover a tile shows, when the item is about one. */
  albumId: number | null;
}

export interface ExportContent {
  title: string;
  /** "in Plisto". */
  tag: string;
  /** "1,102 plays, about 71 hours", under the tag beside the sleeve. */
  summary: string;
  /** "in Plisto . 1,102 plays", the one-line sub of the chart and grid layouts. */
  subLine: string;
  foot: string;
  year: number;
  /** The small caption under the year on the sleeve. */
  sleeveCaption: string;
  monthLetters: string[];
  months: { plays: number; foot: string; tip: string }[];
  /** The busiest month's album colour, the record label's colour; null for a year with no album. */
  labelColor: string | null;
  hours: number[];
  /** "23:00" in the clock's centre. */
  peakHour: string | null;
  decades: { label: string; plays: number; share: string }[];
  library: { total: number; played: number };
  entries: Partial<Record<ExportItem, ExportEntry>>;
}

/** What building the content needs beyond the review: the page's wording context and the bar colours. */
export interface ContentContext extends NoteContext {
  monthColors: { foot: string; tip: string }[];
  labelColor: string | null;
}

const entry = (over: Partial<ExportEntry> & Pick<ExportEntry, "label" | "what">): ExportEntry => ({
  right: null,
  sub: null,
  figure: null,
  albumId: null,
  ...over,
});

const pct = (part: number, whole: number): string => `${Math.round((part / Math.max(1, whole)) * 100)}%`;

const hourLabel = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;

/** The note behind a list item, as the page words it. */
function fromNote(spec: NoteSpec | undefined, ctx: ContentContext, sub: (spec: NoteSpec) => string | null): ExportEntry | null {
  if (!spec) return null;
  const note = describeNote(spec, ctx);
  const albumId = note.art?.kind === "album" ? note.art.albumId : null;
  return entry({ label: note.label, what: note.what, right: note.right, sub: sub(spec), albumId });
}

/** Everything the image can show for a review. Items with nothing behind them have no entry. */
export function exportContent(review: YearReview, page: ReviewPage, ctx: ContentContext): ExportContent {
  const { t, locale } = ctx;
  const x = (d: Dict) => d.year.export.image;
  const plays = t((d) => x(d).plays, { n: review.plays });
  const listened = page.listened
    ? page.listened.unit === "hours"
      ? t(page.listened.exact ? (d) => x(d).hoursExact : (d) => x(d).hoursAbout, { n: page.listened.n })
      : t(page.listened.exact ? (d) => x(d).minutesExact : (d) => x(d).minutesAbout, { n: page.listened.n })
    : null;
  const tag = t((d) => x(d).inPlisto);
  const monthName = new Intl.DateTimeFormat(locale, { month: "long" });
  const letters = new Intl.DateTimeFormat(locale, { month: "narrow" });
  const note = (kind: NoteSpec["kind"]) => page.notes.find((n) => n.kind === kind);
  const entries: Partial<Record<ExportItem, ExportEntry>> = {};

  const maxMonth = Math.max(0, ...review.months.map((m) => m.plays));
  if (maxMonth > 0) {
    const busiest = review.months.findIndex((m) => m.plays === maxMonth);
    const month = monthName.format(new Date(2001, busiest, 1));
    entries.months = entry({
      label: t((d) => x(d).monthsLabel),
      what: t((d) => x(d).busiest, { month }),
      right: formatCount(maxMonth),
    });
  }
  if (review.peak_hour != null) {
    const time = hourLabel(review.peak_hour);
    entries.clock = entry({ label: t((d) => x(d).clockLabel), what: t((d) => x(d).myHour, { time }) });
  }
  const tagged = review.decades.reduce((sum, d) => sum + d.plays, 0);
  const lead = review.decades[0];
  if (lead) {
    entries.decades = entry({
      label: t((d) => x(d).decadesLabel),
      what: t((d) => x(d).mostly, { decade: lead.decade }),
      right: pct(lead.plays, tagged),
    });
  }

  const playsOf = (spec: NoteSpec) =>
    spec.kind === "topAlbum" || spec.kind === "onRepeat" ? t((d) => d.year.notes.topAlbumPlays, { n: spec.plays }) : null;
  const top = fromNote(note("topAlbum"), ctx, playsOf);
  if (top) entries.topAlbum = top;
  const repeat = fromNote(note("onRepeat"), ctx, playsOf);
  if (repeat) entries.onRepeat = repeat;
  const night = fromNote(note("longestNight"), ctx, () => null);
  if (night) entries.longestNight = { ...night, figure: night.right, sub: night.what, albumId: null };
  const marathon = fromNote(note("marathon"), ctx, () => null);
  if (marathon) entries.marathon = { ...marathon, figure: marathon.right, sub: marathon.what, albumId: null };
  const added = fromNote(note("firstAdded"), ctx, () => null);
  if (added) entries.firstAdded = { ...added, sub: added.right };
  const back = fromNote(note("rediscovered"), ctx, () => null);
  if (back) entries.rediscovered = { ...back, sub: back.right };
  const vis = fromNote(note("visualizer"), ctx, () => null);
  if (vis) entries.visualizer = { ...vis, figure: vis.right, sub: vis.what };
  const sung = fromNote(note("karaoke"), ctx, () => null);
  if (sung) entries.karaoke = { ...sung, figure: sung.right, sub: sung.what };

  const fives = review.stars[4] ?? 0;
  const rated = review.stars.reduce((sum, n) => sum + n, 0);
  if (review.hearts > 0 || rated > 0) {
    const label = t((d) => x(d).heartsLabel);
    if (review.hearts > 0) {
      const heartsSub = t((d) => x(d).heartsSub, { n: review.hearts });
      const fivesText = fives > 0 ? t((d) => x(d).fiveStars, { n: fives }) : null;
      entries.heartsStars = entry({
        label,
        what: [t((d) => x(d).heartsWhat, { n: review.hearts }), fivesText].filter(Boolean).join(", "),
        right: formatCount(review.hearts),
        figure: formatCount(review.hearts),
        sub: [heartsSub, fivesText].filter(Boolean).join(", "),
      });
    } else {
      entries.heartsStars = entry({
        label,
        what: t((d) => x(d).ratedWhat, { n: rated }),
        right: formatCount(rated),
        figure: formatCount(rated),
        sub: t((d) => x(d).ratedSub, { n: rated }),
      });
    }
  }

  if (review.albums_total > 0) {
    const what = t((d) => x(d).libraryPlayed, { played: review.albums_played, total: review.albums_total });
    entries.library = entry({
      label: t((d) => x(d).libraryLabel),
      what,
      right: pct(review.albums_played, review.albums_total),
      sub: what,
    });
  }

  return {
    title: t((d) => x(d).title, { year: review.year }),
    tag,
    summary: listened ? t((d) => x(d).summary, { plays, listened }) : plays,
    subLine: `${tag}${DOT}${plays}`,
    foot: t((d) => x(d).foot),
    year: review.year,
    sleeveCaption: t((d) => d.year.sleeve.caption),
    monthLetters: review.months.map((_, i) => letters.format(new Date(2001, i, 1)).toUpperCase()),
    months: review.months.map((m, i) => ({ plays: m.plays, ...(ctx.monthColors[i] ?? { foot: "#96969f", tip: "#c0c0c5" }) })),
    labelColor: ctx.labelColor,
    hours: review.hours,
    peakHour: review.peak_hour != null ? hourLabel(review.peak_hour) : null,
    decades: review.decades.slice(0, MAX_DECADES).map((d) => ({
      label: t((dict) => x(dict).decade, { decade: d.decade }),
      plays: d.plays,
      share: pct(d.plays, tagged),
    })),
    library: { total: review.albums_total, played: review.albums_played },
    entries,
  };
}
