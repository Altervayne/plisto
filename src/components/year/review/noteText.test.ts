// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { describeNote } from "./noteText";
import type { NoteContext } from "./noteText";

// -- State Imports --
import { at } from "../../../state/year/reviewFixtures";

// -- i18n Imports --
import { createT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../../types";

const album = (id: number, title: string, artist: string): AlbumRow =>
  ({ id, title, album_artist: artist, year: 2023, genre: null, cover_id: null, kind: "album", track_count: 10, created_at: 0, updated_at: 0 }) as AlbumRow;
const track = (id: number, title: string, artist: string): TrackRow =>
  ({ id, filename: `${title}.mp3`, raw_title: title, raw_artist: artist, title_edit: null, artist_edit: null }) as unknown as TrackRow;

const albums = new Map([
  [1, album(1, "Concrete Orchard", "Ama Ferro")],
  [2, album(2, "Ringroad", "Hen Party Ghosts")],
]);
const tracks = new Map([
  [8, track(8, "Ringroad Psalm", "Hen Party Ghosts")],
  [7, track(7, "Out of Season Rates", "Vashti Holm")],
]);
const ctx: NoteContext = {
  t: createT("en"),
  locale: "en",
  album: (id) => albums.get(id),
  track: (id) => tracks.get(id),
  trackAlbumId: (id) => (id === 7 ? 2 : null),
  visualizerName: (kind) => kind.toUpperCase(),
  visualizerFamilyName: (kind) => (kind === "ridge" ? "Classic" : null),
};

describe("describeNote", () => {
  it("says a top album played in every track at least n times", () => {
    const note = describeNote({ kind: "topAlbum", albumId: 1, plays: 315, members: 11, minMemberPlays: 9 }, ctx);
    expect(note.what).toBe("Concrete Orchard");
    expect(note.line).toBe("Ama Ferro. 315 plays, all 11 tracks at least 9 times each");
    expect(note.right).toBe("315");
  });

  it("keeps to the plays when not every track was played", () => {
    const note = describeNote({ kind: "topAlbum", albumId: 1, plays: 30, members: 11, minMemberPlays: 0 }, ctx);
    expect(note.line).toBe("Ama Ferro. 30 plays");
  });

  it("names the best day of the track on repeat", () => {
    const note = describeNote(
      { kind: "onRepeat", trackId: 8, albumId: 2, plays: 58, bestDay: { year: 2027, month: 4, day: 3 }, bestDayPlays: 9 },
      ctx,
    );
    expect(note.what).toBe("Ringroad Psalm");
    expect(note.line).toBe("Hen Party Ghosts. 58 plays, 9 of them on 3 April");
  });

  it("estimates the longest night and keeps its strip", () => {
    const note = describeNote(
      {
        kind: "longestNight",
        albumId: 1,
        startAt: at(2027, 3, 13, 21, 40),
        endAt: at(2027, 3, 14, 2, 55),
        tracks: 71,
        estimated: true,
        run: "own",
        runStartAt: at(2027, 3, 13, 21, 40),
        runEndAt: at(2027, 3, 14, 2, 55),
      },
      ctx,
    );
    expect(note.line).toBe("About 5 h 15 min, 71 tracks, mostly Concrete Orchard");
    expect(note.right).toBe("5:15");
    expect(note.night?.tracks).toBe(71);
  });

  it("calls a night cut from a longer run its night shift, with the run's length", () => {
    const note = describeNote(
      {
        kind: "longestNight",
        albumId: 1,
        startAt: at(2027, 12, 5, 18),
        endAt: at(2027, 12, 6, 6),
        tracks: 220,
        estimated: false,
        run: "marathon",
        runStartAt: at(2027, 12, 5, 7, 22),
        runEndAt: at(2027, 12, 6, 12, 13),
      },
      ctx,
    );
    expect(note.what).toBe("Sunday 5 December, 18:00 to 06:00");
    expect(note.line).toBe("12 h of a 28 h 51 min run, 220 tracks");
  });

  it("dates a marathon across two days, and one inside a day", () => {
    const across = describeNote(
      { kind: "marathon", albumId: 1, startAt: at(2027, 12, 5, 7, 22), endAt: at(2027, 12, 6, 12, 13), tracks: 531, estimated: false },
      ctx,
    );
    expect(across.what).toBe("Sunday 5 December, 07:22 to Monday, 12:13");
    expect(across.line).toBe("28 h 51 min, 531 tracks, mostly Concrete Orchard");
    expect(across.right).toBe("28:51");
    const day = describeNote(
      { kind: "marathon", albumId: null, startAt: at(2027, 8, 7, 13, 10), endAt: at(2027, 8, 7, 18, 40), tracks: 80, estimated: true },
      ctx,
    );
    expect(day.what).toBe("Saturday 7 August, 13:10 to 18:40");
    expect(day.line).toBe("About 5 h 30 min, 80 tracks");
  });

  it("says when the whole library arrived on one day", () => {
    const note = describeNote({ kind: "firstAdded", albumId: 1, createdAt: at(2027, 11, 18), sameDay: 212, albumsAdded: 212 }, ctx);
    expect(note.what).toBe("All 212 albums came in on 18 November");
    expect(note.line).toBe("Concrete Orchard was filed first");
  });

  it("says the first of several albums added", () => {
    const note = describeNote({ kind: "firstAdded", albumId: 1, createdAt: at(2027, 1, 4), sameDay: 1, albumsAdded: 23 }, ctx);
    expect(note.line).toBe("Ama Ferro. Filed on 4 January, the first of 23 albums new this year");
    expect(note.right).toBe("4 Jan");
  });

  it("describes a first play with its album and time", () => {
    const note = describeNote({ kind: "firstPlay", trackId: 7, at: at(2027, 9, 12, 20, 14) }, ctx);
    expect(note.line).toBe("Vashti Holm, Ringroad. 12 September at 20:14, the first thing Plisto heard you play");
    expect(note.art).toEqual({ kind: "album", albumId: 2 });
  });

  it("describes a rediscovery in months", () => {
    const note = describeNote({ kind: "rediscovered", albumId: 1, backAt: at(2027, 8, 2), gapMonths: 14, monthPlays: 52 }, ctx);
    expect(note.line).toBe("Ama Ferro. Back on 2 August after 14 months untouched, then 52 plays that month");
    expect(note.right).toBe("14 mo");
  });

  it("keeps the waiting row quiet, in months or weeks", () => {
    const months = describeNote({ kind: "rediscoveredLater", knownMonths: 3 }, ctx);
    expect(months.quiet).toBe(true);
    expect(months.what).toContain("known your plays for 3 months");
    expect(describeNote({ kind: "rediscoveredLater", knownMonths: 0 }, ctx).what).toContain("a few weeks");
  });

  it("names the most watched visualizer with its family when it has one", () => {
    const withFamily = describeNote({ kind: "visualizer", visualizerKind: "ridge", plays: 12, secs: 3600 }, ctx);
    expect(withFamily.what).toBe("RIDGE");
    expect(withFamily.line).toBe("Classic family. 12 plays with it on screen, 1 h in all");
    const bare = describeNote({ kind: "visualizer", visualizerKind: "gone", plays: 1, secs: 60 }, ctx);
    expect(bare.line).toBe("1 play with it on screen, 1 min in all");
  });

  it("reports the karaoke figure", () => {
    const note = describeNote({ kind: "karaoke", plays: 12, tracks: 9, secs: 7200 }, ctx);
    expect(note.what).toBe("9 songs");
    expect(note.line).toBe("12 plays with the lyrics sweeping along, 2 h in all");
    expect(note.right).toBe("12");
  });

  it("falls back to Untitled for a track that is gone", () => {
    const note = describeNote({ kind: "onRepeat", trackId: 99, albumId: null, plays: 6, bestDay: { year: 2027, month: 1, day: 2 }, bestDayPlays: 1 }, ctx);
    expect(note.what).toBe("Untitled");
    expect(note.line).toBe("6 plays");
  });
});
