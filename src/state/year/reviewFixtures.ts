// -- Type Imports --
import type { YearReview } from "../../types";

/** Unix seconds of a local date, so a fixture reads the same in every time zone. */
export const at = (y: number, m: number, d: number, h = 12, min = 0): number =>
  Math.floor(new Date(y, m - 1, d, h, min).getTime() / 1000);

/** A full 2027 review with every figure present; tests override what they vary. */
export function review(over: Partial<YearReview> = {}): YearReview {
  return {
    year: 2027,
    plays: 1102,
    since: { kind: "year", at: at(2027, 1, 1, 0) },
    log_start: at(2026, 9, 12),
    resets: [],
    first_play: { track_id: 7, at: at(2027, 1, 1, 9) },
    listened_secs: 71 * 3600,
    listened_exact: false,
    months: Array.from({ length: 12 }, (_, i) => ({ plays: 50 + i * 10, album_id: 1 + (i % 3) })),
    busiest_week: { start: { year: 2027, month: 3, day: 8 }, plays: 90 },
    hours: new Array<number>(24).fill(10),
    peak_hour: 21,
    quiet_hour: 5,
    decades: [{ decade: 2020, plays: 600 }],
    untagged_plays: 10,
    top_album: { album_id: 1, plays: 315, members: 11, members_played: 11, min_member_plays: 9 },
    on_repeat: { track_id: 8, album_id: 2, plays: 58, best_day: { year: 2027, month: 4, day: 3 }, best_day_plays: 9 },
    longest_night: {
      start_at: at(2027, 3, 13, 21, 40),
      end_at: at(2027, 3, 14, 2, 55),
      tracks: 71,
      album_id: 3,
      estimated: true,
      session_start_at: at(2027, 3, 13, 21, 40),
      session_end_at: at(2027, 3, 14, 2, 55),
      clipped: false,
    },
    marathon: { start_at: at(2027, 8, 7, 10), end_at: at(2027, 8, 7, 16, 30), tracks: 104, album_id: 1, estimated: false },
    hearts: 40,
    stars: [1, 2, 3, 4, 5],
    first_added: { album_id: 4, created_at: at(2027, 1, 4), same_day: 1 },
    albums_added: 23,
    rediscovered: { album_id: 5, last_before: at(2026, 6, 2), back_at: at(2027, 8, 2), plays_after: 52, month_plays: 52 },
    albums_total: 212,
    albums_played: 164,
    visualizers: [{ kind: "ridge", plays: 200, secs: 20000 }],
    karaoke: { plays: 12, tracks: 9, secs: 2000 },
    albums: [],
    top_tracks: [
      { track_id: 8, plays: 58 },
      { track_id: 9, plays: 40 },
    ],
    ...over,
  };
}

/** A year with no plays. */
export const noPlays = (): YearReview =>
  review({
    plays: 0,
    first_play: null,
    listened_secs: 0,
    months: Array.from({ length: 12 }, () => ({ plays: 0, album_id: null })),
    busiest_week: null,
    peak_hour: null,
    quiet_hour: null,
    decades: [],
    top_album: null,
    on_repeat: null,
    longest_night: null,
    marathon: null,
    first_added: null,
    albums_added: 0,
    rediscovered: null,
    albums_played: 0,
    visualizers: [],
    karaoke: null,
    top_tracks: [],
  });
