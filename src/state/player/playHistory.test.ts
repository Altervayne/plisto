// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { resolveRediscover, resolveTrackRows } from "./playHistory";

// -- Type Imports --
import type { HistoryRow, TrackRow } from "../../types";

// A minimal row carrying only the id the resolve reads; the rest take inert defaults.
function row(id: number): TrackRow {
  return {
    id,
    source_path: "",
    filename: "",
    ext: "flac",
    size_bytes: 0,
    mtime: 0,
    duration_secs: null,
    raw_title: null,
    raw_artist: null,
    raw_album: null,
    raw_album_artist: null,
    raw_track_no: null,
    raw_disc_no: null,
    raw_year: null,
    raw_genre: null,
    scanned_at: 0,
    missing_at: null,
    display_path: null,
    title_edit: null,
    artist_edit: null,
    album_edit: null,
    album_artist_edit: null,
    year_edit: null,
    disc_edit: null,
    genre_ids: [],
  };
}

describe("resolveTrackRows", () => {
  const tracks = [row(1), row(2), row(3)];

  it("maps ids to rows in the id order, not the index order", () => {
    expect(resolveTrackRows([3, 1], tracks).map((r) => r.id)).toEqual([3, 1]);
  });

  it("drops an id the index no longer carries", () => {
    expect(resolveTrackRows([2, 99, 1], tracks).map((r) => r.id)).toEqual([2, 1]);
  });

  it("returns nothing for a cold empty result", () => {
    expect(resolveTrackRows([], tracks)).toEqual([]);
  });
});

describe("resolveRediscover", () => {
  const hist = (track_id: number, play_count: number): HistoryRow => ({
    track_id,
    play_count,
    last_played_at: 1000 + track_id,
    completed_count: 0,
  });

  it("keeps present tracks in the read's order with their stats", () => {
    const { rows, stats } = resolveRediscover([hist(2, 9), hist(1, 4)], [row(1), row(2)]);
    expect(rows.map((r) => r.id)).toEqual([2, 1]);
    expect(stats.get(2)).toEqual({ playCount: 9, lastPlayedAt: 1002 });
  });

  it("drops unknown ids and tracks gone from disk, from rows and stats alike", () => {
    const gone = { ...row(3), missing_at: 5 };
    const { rows, stats } = resolveRediscover([hist(99, 8), hist(3, 7), hist(1, 3)], [row(1), gone]);
    expect(rows.map((r) => r.id)).toEqual([1]);
    expect([...stats.keys()]).toEqual([1]);
  });

  it("answers empty for an empty read", () => {
    expect(resolveRediscover([], [row(1)]).rows).toEqual([]);
  });
});

describe("resolveRediscover limit", () => {
  it("cuts to the limit after dropping missing tracks, so the list stays full", () => {
    const gone = { ...row(1), missing_at: 5 };
    const history = [1, 2, 3, 4].map((id) => ({ track_id: id, play_count: 5, last_played_at: 10, completed_count: 0 }));
    const { rows, stats } = resolveRediscover(history, [gone, row(2), row(3), row(4)], 2);
    expect(rows.map((r) => r.id)).toEqual([2, 3]);
    expect([...stats.keys()]).toEqual([2, 3]);
  });
});
