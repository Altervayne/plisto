/*
 * The words of the two listening-run steps: the longest night and the marathon. A night cut from a
 * longer run says so instead of reading as if the listening began at 18:00; the marathon's line follows
 * when it ran, and its small type carries the real days and hours.
 */

// -- Utils Imports --
import { formatClockTime, formatTotalLength } from "../../../lib/format";

// -- Local Imports --
import { marathonVariant } from "./storyVariants";
import { albumTitle, runWhen } from "../review/noteText";

// -- State Imports --
import { nightEvening } from "../../../state/year/yearDates";

// -- Type Imports --
import type { Dict } from "../../../i18n/en";
import type { NoteContext } from "../review/noteText";
import type { StepView } from "./storyLines";
import type { StepSpec } from "./storySteps";
import type { MarathonVariant } from "./storyVariants";

const MARATHON_LINES: Record<MarathonVariant, (d: Dict) => string> = {
  dayAndNight: (d) => d.year.story.marathon.lineDayAndNight,
  night: (d) => d.year.story.marathon.lineNight,
  morning: (d) => d.year.story.marathon.lineMorning,
  daylong: (d) => d.year.story.marathon.lineDaylong,
  afternoon: (d) => d.year.story.marathon.lineAfternoon,
  intoNight: (d) => d.year.story.marathon.lineIntoNight,
};

/** The longest night's words. */
export function describeNight(spec: StepSpec & { kind: "longestNight" }, ctx: NoteContext): StepView {
  const { t, locale } = ctx;
  const length = formatTotalLength(spec.endAt - spec.startAt, t);
  const album = spec.albumId != null ? ctx.album(spec.albumId) : undefined;
  const when = {
    day: nightEvening(spec.startAt, locale),
    from: formatClockTime(spec.startAt),
    to: formatClockTime(spec.endAt),
  };
  const line =
    spec.run === "marathon"
      ? t((d) => d.year.story.night.lineMarathon, when)
      : spec.run === "longer"
        ? t((d) => d.year.story.night.lineLonger, {
            from: when.from,
            to: when.to,
            runFrom: formatClockTime(spec.runStartAt),
            runTo: formatClockTime(spec.runEndAt),
          })
        : album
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

/** The marathon's words. */
export function describeMarathon(spec: StepSpec & { kind: "marathon" }, ctx: NoteContext): StepView {
  const { t, locale } = ctx;
  const length = formatTotalLength(spec.endAt - spec.startAt, t);
  const album = spec.albumId != null ? ctx.album(spec.albumId) : undefined;
  const when = runWhen(spec.startAt, spec.endAt, t, locale);
  return {
    key: spec.kind,
    kicker: t((d) => d.year.story.marathon.kicker),
    big: spec.estimated ? t((d) => d.year.story.marathon.bigAbout, { length }) : t((d) => d.year.story.marathon.big, { length }),
    count: null,
    line: t(MARATHON_LINES[marathonVariant(spec.startAt, spec.endAt)]),
    data: album
      ? t((d) => d.year.story.marathon.dataAlbum, { when, n: spec.tracks, album: albumTitle(album, t) })
      : t((d) => d.year.story.marathon.data, { when, n: spec.tracks }),
  };
}
