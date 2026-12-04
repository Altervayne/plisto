// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { lyricBoxShows } from "./lyricBoxShows";

// -- Type Imports --
import type { LyricsTimeline } from "../../../state/player/lyricsTimeline";

const timeline = (rows: number): LyricsTimeline => ({
  rows: Array.from({ length: rows }, () => ({}) as LyricsTimeline["rows"][number]),
  times: [],
  timedRows: [],
});

describe("lyricBoxShows", () => {
  it("shows synced rows on the Lyrics column or in karaoke", () => {
    expect(lyricBoxShows("synced", timeline(3), true, false)).toBe(true);
    expect(lyricBoxShows("synced", timeline(3), false, true)).toBe(true);
  });

  it("stays off without the Lyrics column or karaoke", () => {
    expect(lyricBoxShows("synced", timeline(3), false, false)).toBe(false);
  });

  it("stays off for a synced file with no rows", () => {
    expect(lyricBoxShows("synced", timeline(0), true, true)).toBe(false);
  });

  it("stays off for plain lyrics, none, loading and a missing timeline", () => {
    expect(lyricBoxShows("plain", timeline(3), true, true)).toBe(false);
    expect(lyricBoxShows("none", null, true, true)).toBe(false);
    expect(lyricBoxShows("loading", null, true, true)).toBe(false);
    expect(lyricBoxShows("synced", null, true, true)).toBe(false);
  });
});
