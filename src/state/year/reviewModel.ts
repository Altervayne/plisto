/*
 * The view model of the year page: which state the year is in, where its count starts, the credits
 * figures and the liner notes in order. Pure, so every rule that decides what the page shows or skips is
 * tested apart from the layout. A note whose data is empty or below its cut-off is left out, never drawn
 * empty.
 */

// -- Local Imports --
import {
  MAX_NIGHT_SHARE_OF_MARATHON,
  MIN_KARAOKE_PLAYS,
  MIN_NIGHT_SECS,
  MIN_REPEAT_PLAYS,
  MIN_TOP_ALBUM_PLAYS,
  MIN_VISUALIZER_PLAYS,
  THIN_PLAYS,
} from "./yearThresholds";

// -- Type Imports --
import type { LocalDay, YearNight, YearReview } from "../../types";

/** Which kind of year this is: it picks the sealed sleeve, the liner line and the first-year extras. */
export type PageState = "none" | "first" | "thin" | "reset" | "full";

/** Where the count starts when that is not 1 January: the first play ever, or the last reset. */
export interface SinceLine {
  kind: "first" | "reset";
  at: number;
}

/** One month's bar on the sleeve. */
export interface MonthBar {
  plays: number;
  albumId: number | null;
}

/** The time listened, as hours from an hour up and minutes under it. */
export interface Listened {
  unit: "hours" | "minutes";
  n: number;
  exact: boolean;
}

/**
 * What the longest night was cut from: a session of its own, the marathon, or another session longer than
 * the night.
 */
export type NightRun = "own" | "marathon" | "longer";

/** One liner note, by the figures it shows. The page resolves names and covers from the ids. */
export type NoteSpec =
  | { kind: "firstPlay"; trackId: number; at: number }
  | {
      kind: "topAlbum";
      albumId: number;
      plays: number;
      members: number;
      minMemberPlays: number;
    }
  | {
      kind: "onRepeat";
      trackId: number;
      albumId: number | null;
      plays: number;
      bestDay: LocalDay;
      bestDayPlays: number;
    }
  | {
      kind: "longestNight";
      albumId: number | null;
      startAt: number;
      endAt: number;
      tracks: number;
      estimated: boolean;
      run: NightRun;
      runStartAt: number;
      runEndAt: number;
    }
  | { kind: "marathon"; albumId: number | null; startAt: number; endAt: number; tracks: number; estimated: boolean }
  | { kind: "firstAdded"; albumId: number; createdAt: number; sameDay: number; albumsAdded: number }
  | {
      kind: "rediscovered";
      albumId: number;
      backAt: number;
      gapMonths: number;
      monthPlays: number;
    }
  | { kind: "rediscoveredLater"; knownMonths: number }
  | { kind: "visualizer"; visualizerKind: string; plays: number; secs: number }
  | { kind: "karaoke"; plays: number; tracks: number; secs: number };

/** Everything the page draws, before names and covers are resolved. */
export interface ReviewPage {
  year: number;
  state: PageState;
  plays: number;
  since: SinceLine | null;
  listened: Listened | null;
  albumsPlayed: number;
  albumsTotal: number;
  months: MonthBar[];
  notes: NoteSpec[];
}

const DAY_SECS = 86_400;
const MONTH_SECS = 30.44 * DAY_SECS;

/** Where the count starts, or null when it starts with the year. */
export function sinceLine(review: YearReview): SinceLine | null {
  if (review.plays === 0 || review.since.kind === "year") return null;
  return { kind: review.since.kind, at: review.since.at };
}

/** The year's state. A reset outranks a first year, a first year outranks a thin one. */
export function pageState(review: YearReview): PageState {
  if (review.plays === 0) return "none";
  if (review.since.kind === "reset") return "reset";
  if (review.since.kind === "first") return "first";
  return review.plays < THIN_PLAYS ? "thin" : "full";
}

/** The time listened as hours (from one hour) or minutes; null when nothing was heard. */
export function listenedOf(review: YearReview): Listened | null {
  if (review.listened_secs <= 0) return null;
  const hours = review.listened_secs / 3600;
  if (hours >= 1) return { unit: "hours", n: Math.round(hours), exact: review.listened_exact };
  return {
    unit: "minutes",
    n: Math.max(1, Math.round(review.listened_secs / 60)),
    exact: review.listened_exact,
  };
}

/** Whole months between two instants, at least one. */
export function gapMonths(from: number, to: number): number {
  return Math.max(1, Math.round((to - from) / MONTH_SECS));
}

/**
 * The longest night as it is told, with what it was cut from; null when it is too short, or when it is
 * most of the marathon, which then tells it. The page and the story read this one rule.
 */
export function toldNight(review: YearReview): { night: YearNight; run: NightRun } | null {
  const night = review.longest_night;
  if (!night || night.end_at - night.start_at < MIN_NIGHT_SECS) return null;
  const m = review.marathon;
  const marathon = m && m.start_at === night.session_start_at && m.end_at === night.session_end_at ? m : null;
  const length = night.end_at - night.start_at;
  if (marathon && length > MAX_NIGHT_SHARE_OF_MARATHON * (marathon.end_at - marathon.start_at)) return null;
  const run: NightRun = !night.clipped ? "own" : marathon ? "marathon" : "longer";
  return { night, run };
}

/** The liner notes in order; one that has no data, or too little, is not in the list. */
export function notesOf(review: YearReview, state: PageState, nowSecs: number): NoteSpec[] {
  const notes: NoteSpec[] = [];
  if (state === "first" && review.first_play) {
    notes.push({ kind: "firstPlay", trackId: review.first_play.track_id, at: review.first_play.at });
  }
  const top = review.top_album;
  if (top && top.plays >= MIN_TOP_ALBUM_PLAYS) {
    notes.push({
      kind: "topAlbum",
      albumId: top.album_id,
      plays: top.plays,
      members: top.members,
      minMemberPlays: top.min_member_plays,
    });
  }
  const repeat = review.on_repeat;
  if (repeat && repeat.plays >= MIN_REPEAT_PLAYS) {
    notes.push({
      kind: "onRepeat",
      trackId: repeat.track_id,
      albumId: repeat.album_id,
      plays: repeat.plays,
      bestDay: repeat.best_day,
      bestDayPlays: repeat.best_day_plays,
    });
  }
  const told = toldNight(review);
  if (told) {
    const { night, run } = told;
    notes.push({
      kind: "longestNight",
      albumId: night.album_id,
      startAt: night.start_at,
      endAt: night.end_at,
      tracks: night.tracks,
      estimated: night.estimated,
      run,
      runStartAt: night.session_start_at,
      runEndAt: night.session_end_at,
    });
  }
  const marathon = review.marathon;
  if (marathon) {
    notes.push({
      kind: "marathon",
      albumId: marathon.album_id,
      startAt: marathon.start_at,
      endAt: marathon.end_at,
      tracks: marathon.tracks,
      estimated: marathon.estimated,
    });
  }
  if (review.first_added) {
    notes.push({
      kind: "firstAdded",
      albumId: review.first_added.album_id,
      createdAt: review.first_added.created_at,
      sameDay: review.first_added.same_day,
      albumsAdded: review.albums_added,
    });
  }
  const back = review.rediscovered;
  if (back) {
    notes.push({
      kind: "rediscovered",
      albumId: back.album_id,
      backAt: back.back_at,
      gapMonths: gapMonths(back.last_before, back.back_at),
      monthPlays: back.month_plays,
    });
  } else if (state === "first") {
    notes.push({ kind: "rediscoveredLater", knownMonths: Math.round((nowSecs - review.since.at) / MONTH_SECS) });
  }
  // Off is no scene: a play with no visualizer on screen carries none, but a stored "off" is dropped too.
  const seen = review.visualizers.find((v) => v.kind !== "off");
  if (seen && seen.plays >= MIN_VISUALIZER_PLAYS) {
    notes.push({ kind: "visualizer", visualizerKind: seen.kind, plays: seen.plays, secs: seen.secs });
  }
  if (review.karaoke && review.karaoke.plays >= MIN_KARAOKE_PLAYS) {
    notes.push({
      kind: "karaoke",
      plays: review.karaoke.plays,
      tracks: review.karaoke.tracks,
      secs: review.karaoke.secs,
    });
  }
  return notes;
}

/** The whole page's view model for a review. `nowSecs` is injected so the first-year note reads one clock. */
export function reviewPage(review: YearReview, nowSecs: number): ReviewPage {
  const state = pageState(review);
  return {
    year: review.year,
    state,
    plays: review.plays,
    since: sinceLine(review),
    listened: listenedOf(review),
    albumsPlayed: review.albums_played,
    albumsTotal: review.albums_total,
    months: review.months.map((m) => ({ plays: m.plays, albumId: m.album_id })),
    notes: notesOf(review, state, nowSecs),
  };
}

/** Whether the buttons that act on the year's plays are live. */
export function hasPlays(page: ReviewPage): boolean {
  return page.plays > 0;
}

/** The tracks Play the year queues: the year's most played, in that order. */
export function playTheYear(review: YearReview): number[] {
  return review.top_tracks.map((t) => t.track_id);
}
