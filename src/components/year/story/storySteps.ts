/*
 * The steps of a year's story, in order, each with the figures it shows. A step whose data is missing or
 * below its cut-off is left out, never shown empty. Pure over the review, so the skip rules are tested
 * apart from the scrolling layer; the cut-offs shared with the page come from one module.
 */

// -- State Imports --
import {
  MIN_KARAOKE_PLAYS,
  MIN_REPEAT_PLAYS,
  MIN_TOP_ALBUM_PLAYS,
  MIN_VISUALIZER_PLAYS,
} from "../../../state/year/yearThresholds";
import { gapMonths, toldNight } from "../../../state/year/reviewModel";
import type { NightRun } from "../../../state/year/reviewModel";

// -- Type Imports --
import type { LocalDay, YearReview, YearWeek } from "../../../types";

/** The months chart needs this many months with plays. */
export const MIN_STORY_MONTHS = 2;
/** The clock and the decades need this many plays. */
export const MIN_CLOCK_PLAYS = 20;
export const MIN_DECADE_PLAYS = 20;
/** The decades need this share of the plays to carry a year tag, over this many decades. */
export const MIN_TAGGED_SHARE = 0.5;
export const MIN_DECADES = 2;
/** The decades chart shows this many rows; the rest fold into one. */
export const DECADE_ROWS = 4;
/** The hours that count as late at night, from 22:00 to 03:59. */
const LATE_HOURS = [22, 23, 0, 1, 2, 3];

/** One row of the decades chart; `decade` is null for the folded rest. */
export interface DecadeRow {
  decade: number | null;
  plays: number;
  /** Whole percent of the tagged plays. */
  percent: number;
}

/** One step's figures. Names and covers are resolved from the ids when the step is drawn. */
export type StepSpec =
  | { kind: "opening"; plays: number; since: YearReview["since"]; from: number; to: number }
  | {
      kind: "months";
      plays: number[];
      albumIds: (number | null)[];
      peak: number;
      quiet: number | null;
      week: YearWeek | null;
    }
  | { kind: "clock"; hours: number[]; peak: number; quiet: number | null; lateShare: number }
  | { kind: "decades"; rows: DecadeRow[]; untaggedPercent: number }
  | {
      kind: "topAlbum";
      albumId: number;
      plays: number;
      share: number;
      runnerUp: number;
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
  | { kind: "hearts"; hearts: number; stars: number[]; rated: number }
  | { kind: "firstAdded"; albumId: number; createdAt: number; sameDay: number; albumsAdded: number }
  | { kind: "rediscovered"; albumId: number; backAt: number; gapMonths: number; monthPlays: number }
  | { kind: "visualizer"; visualizerKind: string; plays: number; secs: number }
  | { kind: "karaoke"; plays: number; tracks: number; secs: number }
  | { kind: "library"; played: number; total: number };

export type StepKind = StepSpec["kind"];

/** Every step in story order. The visualizer and karaoke steps sit before the closing Library step. */
export const STEP_ORDER: readonly StepKind[] = [
  "opening",
  "months",
  "clock",
  "decades",
  "topAlbum",
  "onRepeat",
  "longestNight",
  "marathon",
  "hearts",
  "firstAdded",
  "rediscovered",
  "visualizer",
  "karaoke",
  "library",
];

/** The index of the largest value, the first one on a tie; -1 for none above zero. */
function argMax(values: readonly number[]): number {
  let best = -1;
  values.forEach((v, i) => {
    if (v > 0 && (best < 0 || v > values[best])) best = i;
  });
  return best;
}

/** The quietest month that still had plays, other than the busiest; null when there is none. */
export function quietMonth(plays: readonly number[], peak: number): number | null {
  let best: number | null = null;
  plays.forEach((v, i) => {
    if (v > 0 && i !== peak && (best == null || v < plays[best])) best = i;
  });
  return best;
}

/** The share of plays heard late at night. */
export function lateShare(hours: readonly number[]): number {
  const total = hours.reduce((sum, v) => sum + v, 0);
  if (total === 0) return 0;
  return LATE_HOURS.reduce((sum, h) => sum + (hours[h] ?? 0), 0) / total;
}

/**
 * The decades chart rows: the busiest decades, newest first, and the rest folded into one row. Percents
 * are of the plays that carry a year tag.
 */
export function decadeRows(decades: YearReview["decades"]): DecadeRow[] {
  const tagged = decades.reduce((sum, d) => sum + d.plays, 0);
  if (tagged === 0) return [];
  const byPlays = [...decades].filter((d) => d.plays > 0).sort((a, b) => b.plays - a.plays);
  const kept = byPlays.slice(0, DECADE_ROWS).sort((a, b) => b.decade - a.decade);
  const rest = byPlays.slice(DECADE_ROWS).reduce((sum, d) => sum + d.plays, 0);
  const percent = (plays: number) => Math.round((plays / tagged) * 100);
  const rows: DecadeRow[] = kept.map((d) => ({ decade: d.decade, plays: d.plays, percent: percent(d.plays) }));
  if (rest > 0) rows.push({ decade: null, plays: rest, percent: percent(rest) });
  return rows;
}

function opening(review: YearReview, nowSecs: number): StepSpec | null {
  if (review.plays < 1) return null;
  const yearEnd = Math.floor(new Date(review.year + 1, 0, 1).getTime() / 1000) - 1;
  return { kind: "opening", plays: review.plays, since: review.since, from: review.since.at, to: Math.min(nowSecs, yearEnd) };
}

function months(review: YearReview): StepSpec | null {
  const plays = review.months.map((m) => m.plays);
  if (plays.filter((p) => p > 0).length < MIN_STORY_MONTHS) return null;
  const peak = argMax(plays);
  return {
    kind: "months",
    plays,
    albumIds: review.months.map((m) => m.album_id),
    peak,
    quiet: quietMonth(plays, peak),
    week: review.busiest_week,
  };
}

function clock(review: YearReview): StepSpec | null {
  if (review.plays < MIN_CLOCK_PLAYS || review.peak_hour == null) return null;
  return {
    kind: "clock",
    hours: review.hours,
    peak: review.peak_hour,
    quiet: review.quiet_hour,
    lateShare: lateShare(review.hours),
  };
}

function decades(review: YearReview): StepSpec | null {
  if (review.plays < MIN_DECADE_PLAYS) return null;
  const tagged = review.decades.reduce((sum, d) => sum + d.plays, 0);
  const all = tagged + review.untagged_plays;
  if (all === 0 || tagged / all < MIN_TAGGED_SHARE) return null;
  if (review.decades.filter((d) => d.plays > 0).length < MIN_DECADES) return null;
  return { kind: "decades", rows: decadeRows(review.decades), untaggedPercent: Math.round((review.untagged_plays / all) * 100) };
}

function topAlbum(review: YearReview): StepSpec | null {
  const top = review.top_album;
  if (!top || top.plays < MIN_TOP_ALBUM_PLAYS) return null;
  const runnerUp = review.albums.find((a) => a.album_id !== top.album_id)?.plays ?? 0;
  return {
    kind: "topAlbum",
    albumId: top.album_id,
    plays: top.plays,
    share: review.plays > 0 ? top.plays / review.plays : 0,
    runnerUp,
    members: top.members,
    minMemberPlays: top.min_member_plays,
  };
}

function onRepeat(review: YearReview): StepSpec | null {
  const repeat = review.on_repeat;
  if (!repeat || repeat.plays < MIN_REPEAT_PLAYS) return null;
  return {
    kind: "onRepeat",
    trackId: repeat.track_id,
    albumId: repeat.album_id,
    plays: repeat.plays,
    bestDay: repeat.best_day,
    bestDayPlays: repeat.best_day_plays,
  };
}

function longestNight(review: YearReview): StepSpec | null {
  const told = toldNight(review);
  if (!told) return null;
  const { night, run } = told;
  return {
    kind: "longestNight",
    albumId: night.album_id,
    startAt: night.start_at,
    endAt: night.end_at,
    tracks: night.tracks,
    estimated: night.estimated,
    run,
    runStartAt: night.session_start_at,
    runEndAt: night.session_end_at,
  };
}

function marathon(review: YearReview): StepSpec | null {
  const m = review.marathon;
  if (!m) return null;
  return { kind: "marathon", albumId: m.album_id, startAt: m.start_at, endAt: m.end_at, tracks: m.tracks, estimated: m.estimated };
}

function hearts(review: YearReview): StepSpec | null {
  const rated = review.stars.reduce((sum, n) => sum + n, 0);
  if (review.hearts < 1 && rated < 1) return null;
  return { kind: "hearts", hearts: review.hearts, stars: review.stars, rated };
}

function firstAdded(review: YearReview): StepSpec | null {
  const first = review.first_added;
  if (!first) return null;
  return {
    kind: "firstAdded",
    albumId: first.album_id,
    createdAt: first.created_at,
    sameDay: first.same_day,
    albumsAdded: Math.max(1, review.albums_added),
  };
}

function rediscovered(review: YearReview): StepSpec | null {
  const back = review.rediscovered;
  if (!back) return null;
  return {
    kind: "rediscovered",
    albumId: back.album_id,
    backAt: back.back_at,
    gapMonths: gapMonths(back.last_before, back.back_at),
    monthPlays: back.month_plays,
  };
}

function visualizer(review: YearReview): StepSpec | null {
  // Off is no scene, so a stored "off" never names the step.
  const seen = review.visualizers.find((v) => v.kind !== "off");
  if (!seen || seen.plays < MIN_VISUALIZER_PLAYS) return null;
  return { kind: "visualizer", visualizerKind: seen.kind, plays: seen.plays, secs: seen.secs };
}

function karaoke(review: YearReview): StepSpec | null {
  const k = review.karaoke;
  if (!k || k.plays < MIN_KARAOKE_PLAYS) return null;
  return { kind: "karaoke", plays: k.plays, tracks: k.tracks, secs: k.secs };
}

function library(review: YearReview): StepSpec | null {
  if (review.albums_total < 1 || review.plays < 1) return null;
  return { kind: "library", played: Math.min(review.albums_played, review.albums_total), total: review.albums_total };
}

const BUILDERS: Record<StepKind, (review: YearReview, nowSecs: number) => StepSpec | null> = {
  opening,
  months,
  clock,
  decades,
  topAlbum,
  onRepeat,
  longestNight,
  marathon,
  hearts,
  firstAdded,
  rediscovered,
  visualizer,
  karaoke,
  library,
};

/** The steps a review tells, in story order. A year with no plays tells none. */
export function storySteps(review: YearReview, nowSecs: number): StepSpec[] {
  if (review.plays < 1) return [];
  return STEP_ORDER.map((kind) => BUILDERS[kind](review, nowSecs)).filter((s): s is StepSpec => s != null);
}

/**
 * The kinds of step a review tells, in story order: the one rule for which figures a year has, read by
 * every surface that offers them.
 */
export function storyKinds(review: YearReview): StepKind[] {
  // The clock only bounds the opening's date range, never whether a step is told.
  return storySteps(review, 0).map((step) => step.kind);
}

/** The album whose colours bloom behind a step, or null for the accent's. */
export function bloomAlbum(step: StepSpec): number | null {
  switch (step.kind) {
    case "months":
      return step.peak >= 0 ? step.albumIds[step.peak] : null;
    case "topAlbum":
    case "onRepeat":
    case "longestNight":
    case "marathon":
    case "firstAdded":
    case "rediscovered":
      return step.albumId;
    default:
      return null;
  }
}

/** How many covers the first-added step stacks. */
export const ADDED_STACK = 3;

/**
 * The covers stacked on the first-added step, back to front: the albums filed next in the year behind,
 * the first one filed on top.
 */
export function addedStack(
  albums: readonly { id: number; created_at: number }[],
  firstId: number,
  year: number,
): number[] {
  const from = Math.floor(new Date(year, 0, 1).getTime() / 1000);
  const to = Math.floor(new Date(year + 1, 0, 1).getTime() / 1000);
  const next = albums
    .filter((a) => a.id !== firstId && a.created_at >= from && a.created_at < to)
    .sort((a, b) => a.created_at - b.created_at || a.id - b.id)
    .slice(0, ADDED_STACK - 1)
    .map((a) => a.id);
  return [...next.reverse(), firstId];
}
