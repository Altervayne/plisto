/*
 * The words of the liner notes: each note spec from the view model resolved against the library into the
 * kind label, the name, the line under it and the figure on its right. Pure over an injected context, so
 * the wording rules are tested without a library or a DOM.
 */

// -- Utils Imports --
import { formatClockTime, formatCount, formatTotalLength } from "../../../lib/format";

// -- State Imports --
import {
  dayMonth,
  dayMonthShort,
  localDayLabel,
  nightEvening,
  sameLocalDay,
  weekdayDayMonth,
  weekdayName,
} from "../../../state/year/yearDates";
import type { NoteSpec } from "../../../state/year/reviewModel";

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { Locale } from "../../../i18n/types";
import type { AlbumRow, TrackRow } from "../../../types";

/** What a note needs from the library and the visualizer tables. A gone id resolves to undefined or null. */
export interface NoteContext {
  t: Translate;
  locale: Locale;
  album: (id: number) => AlbumRow | undefined;
  track: (id: number) => TrackRow | undefined;
  /** The id of the album a track is filed in, if any. */
  trackAlbumId: (trackId: number) => number | null;
  visualizerName: (kind: string) => string;
  /** The family's localized name, or null for a kind with no family. */
  visualizerFamilyName: (kind: string) => string | null;
}

/** The art beside a note: an album's cover, or a glyph for a note that has no album. */
export type NoteArt =
  | { kind: "album"; albumId: number | null }
  | { kind: "visualizer"; visualizerKind: string }
  | { kind: "karaoke" };

/** One note ready to draw. A quiet note has a name only, no art and no figure. */
export interface NoteView {
  key: string;
  label: string;
  what: string;
  line: string | null;
  right: string | null;
  art: NoteArt | null;
  night: { startAt: number; endAt: number; tracks: number } | null;
  quiet: boolean;
}

function trackTitle(track: TrackRow | undefined, t: Translate): string {
  return track ? (track.title_edit ?? track.raw_title ?? track.filename) : t((d) => d.albums.untitled);
}

export function albumTitle(album: AlbumRow | undefined, t: Translate): string {
  return album?.title ?? t((d) => d.albums.untitled);
}

/** "Who. rest", or the rest alone when there is no who. */
function lead(who: string, rest: string, t: Translate): string {
  return who ? t((d) => d.year.notes.lead, { who, rest }) : rest;
}

/** A length as "h:mm". */
function hoursMinutes(secs: number): string {
  const minutes = Math.round(secs / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** When a run went, with its day and times: "Saturday 5 December, 07:22 to Sunday, 12:13". */
export function runWhen(startAt: number, endAt: number, t: Translate, locale: Locale): string {
  const day = weekdayDayMonth(startAt, locale);
  const from = formatClockTime(startAt);
  const to = formatClockTime(endAt);
  return sameLocalDay(startAt, endAt)
    ? t((d) => d.year.notes.marathonDay, { day, from, to })
    : t((d) => d.year.notes.marathonAcross, { day, from, endDay: weekdayName(endAt, locale), to });
}

const base = { right: null, art: null, night: null, quiet: false, line: null } as const;

/** Resolves one note spec. */
export function describeNote(spec: NoteSpec, ctx: NoteContext): NoteView {
  const { t, locale } = ctx;
  switch (spec.kind) {
    case "firstPlay": {
      const track = ctx.track(spec.trackId);
      const albumId = ctx.trackAlbumId(spec.trackId);
      const album = albumId != null ? ctx.album(albumId) : undefined;
      const who = [track?.artist_edit ?? track?.raw_artist, album?.title].filter(Boolean).join(", ");
      const rest = t((d) => d.year.notes.firstPlayLine, { date: dayMonth(spec.at, locale), time: formatClockTime(spec.at) });
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.firstPlay),
        what: trackTitle(track, t),
        line: lead(who, rest, t),
        right: dayMonthShort(spec.at, locale),
        art: { kind: "album", albumId },
      };
    }
    case "topAlbum": {
      const album = ctx.album(spec.albumId);
      const rest =
        spec.minMemberPlays >= 2
          ? t((d) => d.year.notes.topAlbumEach, { plays: spec.plays, tracks: spec.members, min: spec.minMemberPlays })
          : spec.minMemberPlays === 1
            ? t((d) => d.year.notes.topAlbumOnce, { plays: spec.plays, tracks: spec.members })
            : t((d) => d.year.notes.topAlbumPlays, { n: spec.plays });
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.topAlbum),
        what: albumTitle(album, t),
        line: lead(album?.album_artist ?? "", rest, t),
        right: formatCount(spec.plays),
        art: { kind: "album", albumId: spec.albumId },
      };
    }
    case "onRepeat": {
      const track = ctx.track(spec.trackId);
      const rest =
        spec.bestDayPlays >= 2
          ? t((d) => d.year.notes.onRepeatDay, {
              plays: spec.plays,
              day: spec.bestDayPlays,
              date: localDayLabel(spec.bestDay, locale),
            })
          : t((d) => d.year.notes.onRepeatPlays, { n: spec.plays });
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.onRepeat),
        what: trackTitle(track, t),
        line: lead(track?.artist_edit ?? track?.raw_artist ?? "", rest, t),
        right: formatCount(spec.plays),
        art: { kind: "album", albumId: spec.albumId },
      };
    }
    case "longestNight": {
      const secs = spec.endAt - spec.startAt;
      const length = formatTotalLength(secs, t);
      const span = spec.estimated ? t((d) => d.year.notes.about, { text: length }) : length;
      const tracks = t((d) => d.year.notes.nightTracks, { n: spec.tracks });
      const mostly = spec.albumId != null ? ctx.album(spec.albumId)?.title : null;
      const run = formatTotalLength(spec.runEndAt - spec.runStartAt, t);
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.longestNight),
        what: t((d) => d.year.notes.nightWhat, {
          day: nightEvening(spec.startAt, locale),
          from: formatClockTime(spec.startAt),
          to: formatClockTime(spec.endAt),
        }),
        line:
          spec.run !== "own"
            ? t((d) => d.year.notes.nightShift, { span, run, tracks })
            : mostly
              ? t((d) => d.year.notes.nightMostly, { span, tracks, album: mostly })
              : t((d) => d.year.notes.nightLine, { span, tracks }),
        right: hoursMinutes(secs),
        art: { kind: "album", albumId: spec.albumId },
        night: { startAt: spec.startAt, endAt: spec.endAt, tracks: spec.tracks },
      };
    }
    case "marathon": {
      const secs = spec.endAt - spec.startAt;
      const length = formatTotalLength(secs, t);
      const span = spec.estimated ? t((d) => d.year.notes.about, { text: length }) : length;
      const tracks = t((d) => d.year.notes.nightTracks, { n: spec.tracks });
      const mostly = spec.albumId != null ? ctx.album(spec.albumId)?.title : null;
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.marathon),
        what: runWhen(spec.startAt, spec.endAt, t, locale),
        line: mostly
          ? t((d) => d.year.notes.nightMostly, { span, tracks, album: mostly })
          : t((d) => d.year.notes.nightLine, { span, tracks }),
        right: hoursMinutes(secs),
        art: { kind: "album", albumId: spec.albumId },
      };
    }
    case "firstAdded": {
      const album = ctx.album(spec.albumId);
      const date = dayMonth(spec.createdAt, locale);
      const label = t((d) => d.year.notes.firstAdded);
      const right = dayMonthShort(spec.createdAt, locale);
      const art: NoteArt = { kind: "album", albumId: spec.albumId };
      if (spec.albumsAdded >= 2 && spec.sameDay === spec.albumsAdded) {
        return {
          ...base,
          key: spec.kind,
          label,
          what: t((d) => d.year.notes.addedAllWhat, { n: spec.albumsAdded, date }),
          line: t((d) => d.year.notes.addedAllLine, { title: albumTitle(album, t) }),
          right,
          art,
        };
      }
      const rest =
        spec.albumsAdded >= 2
          ? t((d) => d.year.notes.addedFirst, { n: spec.albumsAdded, date })
          : t((d) => d.year.notes.addedOnly, { date });
      return {
        ...base,
        key: spec.kind,
        label,
        what: albumTitle(album, t),
        line: lead(album?.album_artist ?? "", rest, t),
        right,
        art,
      };
    }
    case "rediscovered": {
      const album = ctx.album(spec.albumId);
      const date = dayMonth(spec.backAt, locale);
      const rest =
        spec.monthPlays > 0
          ? t((d) => d.year.notes.backAfter, { n: spec.gapMonths, date, plays: spec.monthPlays })
          : t((d) => d.year.notes.backBare, { n: spec.gapMonths, date });
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.rediscovered),
        what: albumTitle(album, t),
        line: lead(album?.album_artist ?? "", rest, t),
        right: t((d) => d.year.notes.monthsShort, { n: spec.gapMonths }),
        art: { kind: "album", albumId: spec.albumId },
      };
    }
    case "rediscoveredLater":
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.rediscovered),
        what:
          spec.knownMonths >= 1
            ? t((d) => d.year.notes.laterMonths, { n: spec.knownMonths })
            : t((d) => d.year.notes.laterWeeks),
        quiet: true,
      };
    case "visualizer": {
      const family = ctx.visualizerFamilyName(spec.visualizerKind);
      const plays = t((d) => d.year.notes.visualizerPlays, { n: spec.plays });
      const time = formatTotalLength(spec.secs, t);
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.visualizer),
        what: ctx.visualizerName(spec.visualizerKind),
        line: family
          ? t((d) => d.year.notes.visualizerLine, { family, plays, time })
          : t((d) => d.year.notes.visualizerBare, { plays, time }),
        right: time,
        art: { kind: "visualizer", visualizerKind: spec.visualizerKind },
      };
    }
    case "karaoke":
      return {
        ...base,
        key: spec.kind,
        label: t((d) => d.year.notes.karaoke),
        what: t((d) => d.year.notes.karaokeWhat, { n: spec.tracks }),
        line: t((d) => d.year.notes.karaokeLine, { n: spec.plays, time: formatTotalLength(spec.secs, t) }),
        right: formatCount(spec.plays),
        art: { kind: "karaoke" },
      };
  }
}
