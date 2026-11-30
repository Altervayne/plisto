// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { describeTwin } from "./twinFacts";

// -- i18n Imports --
import { createT } from "../../i18n";

// -- Type Imports --
import type { AlbumRow, AlbumTrackRow } from "../../types";

const t = createT("en");

const album: AlbumRow = {
  id: 140,
  title: "Les Heures creuses",
  album_artist: "Camille Vautrin",
  year: 2020,
  genre: null,
  cover_id: null,
  kind: "album",
  track_count: 4,
  created_at: 0,
  updated_at: 0,
};

const member = (trackId: number, disc: number | null, no: number | null): AlbumTrackRow => ({
  album_id: 140,
  track_id: trackId,
  source_path: "",
  filename: `t${trackId}.flac`,
  duration_secs: 60,
  track_no: no,
  disc_no: disc,
  raw_title: `Track ${trackId}`,
  raw_artist: null,
  title_override: null,
  artist_override: null,
  has_embedded_cover: null,
  missing_at: null,
  keep_own_cover: false,
  genre_ids: [],
});

describe("describeTwin", () => {
  it("lists the first tracks of a two-disc album by disc, then number, whatever order they come in", () => {
    const members = [member(1, 2, 1), member(2, null, 2), member(3, 1, null), member(4, 1, 1), member(5, 2, 2)];
    const facts = describeTwin(album, members, "Untitled", t, "en");
    expect(facts.peek.map((p) => p.id)).toEqual([4, 2, 3]);
    expect(facts.peek.map((p) => p.no)).toEqual(["1", "2", ""]);
    expect(facts.more).toBe(2);
  });

  it("marks a later disc on the number", () => {
    const facts = describeTwin(album, [member(1, 2, 3)], "Untitled", t, "en");
    expect(facts.peek[0].no).toBe("2.3");
  });
});
