/*
 * What the On this day box shows for the day window a year ago: the album played most there, else the
 * first album filed there, else the empty line. Pure over the read and the date, so each case and the
 * empty-state dates are tested apart from the layout.
 */

// -- Unit Imports --
import { dayOnOrBefore, localDayOf, yearAfter } from "./onThisDayDate";

// -- Type Imports --
import type { LocalDay, OnThisDay, OnThisDayPlay } from "../../../types";

/** Why the box is empty: the log is under a year old (with the day it first has one), or the day was quiet. */
export type EmptyReason = "young" | "quiet";

export type OnThisDayView =
  | { kind: "played"; albumId: number; plays: OnThisDayPlay[]; fromAt: number; toAt: number; evening: boolean }
  | { kind: "added"; albumId: number; createdAt: number; sameDay: number }
  | { kind: "empty"; reason: EmptyReason; since: LocalDay | null; startsOn: LocalDay | null };

/** The moment a play started: its stamp when the engine recorded one, else the moment it counted. */
export function playStart(play: OnThisDayPlay): number {
  return play.started_at ?? play.played_at;
}

/** Whether a moment reads as evening or night: from 18:00 to before 04:00 local. */
export function isEvening(secs: number): boolean {
  const hour = new Date(secs * 1000).getHours();
  return hour >= 18 || hour < 4;
}

/** The day the play log's oldest reliable play sits on: the later of its first play and the last reset. */
function floorDay(data: OnThisDay): LocalDay | null {
  const floor = Math.max(data.log_start ?? -Infinity, data.last_reset ?? -Infinity);
  return Number.isFinite(floor) ? localDayOf(new Date(floor * 1000)) : null;
}

/** The view for a read. `today` is the local day the box is drawn on. */
export function onThisDayView(data: OnThisDay, today: LocalDay): OnThisDayView {
  if (data.played && data.played.plays.length > 0) {
    const { album_id, plays } = data.played;
    const fromAt = Math.min(...plays.map(playStart));
    const toAt = Math.max(...plays.map((play) => play.played_at));
    return { kind: "played", albumId: album_id, plays, fromAt, toAt, evening: isEvening(fromAt) };
  }
  if (data.added) {
    return { kind: "added", albumId: data.added.album_id, createdAt: data.added.created_at, sameDay: data.added.same_day };
  }
  const since = floorDay(data);
  const startsOn = since ? yearAfter(since) : null;
  // A log a year old with nothing on this date is a quiet day; a younger one is still filling.
  const young = startsOn == null || !dayOnOrBefore(startsOn, today);
  return { kind: "empty", reason: young ? "young" : "quiet", since, startsOn: young ? startsOn : null };
}
