// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { describeStep } from "./storyLines";
import {
  addedVariant,
  clockVariant,
  heartsVariant,
  leadingDecades,
  marathonVariant,
  recentDecade,
  topAlbumVariant,
} from "./storyVariants";
import { storySteps } from "./storySteps";
import type { NoteContext } from "../review/noteText";
import type { StepSpec } from "./storySteps";

// -- State Imports --
import { at, review } from "../../../state/year/reviewFixtures";

// -- i18n Imports --
import { createT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../../types";

const album = (id: number, title: string, artist: string): AlbumRow =>
  ({ id, title, album_artist: artist, year: 2023, genre: null, cover_id: null, kind: "album", track_count: 11, created_at: 0, updated_at: 0 }) as AlbumRow;
const albums = new Map([
  [1, album(1, "Concrete Orchard", "Ama Ferro")],
  [3, album(3, "Ultramarine Static", "Lio")],
]);
const tracks = new Map([
  [8, { id: 8, filename: "x.mp3", raw_title: "Ringroad Psalm", raw_artist: "Hen Party Ghosts", title_edit: null, artist_edit: null } as unknown as TrackRow],
]);
const ctx: NoteContext = {
  t: createT("en"),
  locale: "en",
  album: (id) => albums.get(id),
  track: (id) => tracks.get(id),
  trackAlbumId: () => null,
  visualizerName: (kind) => kind.toUpperCase(),
  visualizerFamilyName: (kind) => (kind === "ridge" ? "Classic" : null),
};
const NOW = at(2027, 12, 10);
const step = (kind: StepSpec["kind"], r = review({ decades: [{ decade: 2020, plays: 600 }, { decade: 2010, plays: 300 }] })) => {
  const found = storySteps(r, NOW).find((s) => s.kind === kind);
  if (!found) throw new Error(`no ${kind} step`);
  return describeStep(found, 2027, ctx);
};

describe("variant choices", () => {
  it("reads a marathon by its length, then by when it started and ended", () => {
    expect(marathonVariant(at(2027, 12, 5, 7, 22), at(2027, 12, 6, 12, 13))).toBe("dayAndNight");
    expect(marathonVariant(at(2027, 3, 13, 21), at(2027, 3, 14, 3))).toBe("night");
    expect(marathonVariant(at(2027, 3, 13, 8), at(2027, 3, 13, 12, 30))).toBe("morning");
    expect(marathonVariant(at(2027, 3, 13, 9), at(2027, 3, 13, 18))).toBe("daylong");
    expect(marathonVariant(at(2027, 3, 13, 13), at(2027, 3, 13, 18))).toBe("afternoon");
    expect(marathonVariant(at(2027, 3, 13, 15), at(2027, 3, 13, 23))).toBe("intoNight");
    expect(marathonVariant(at(2027, 3, 13, 15), at(2027, 3, 14, 1))).toBe("intoNight");
  });

  it("reads the clock as a night owl's from the late share or a late peak", () => {
    expect(clockVariant(21, 0.34)).toBe("late");
    expect(clockVariant(23, 0)).toBe("late");
    expect(clockVariant(7, 0.05)).toBe("early");
    expect(clockVariant(19, 0.1)).toBe("evening");
    expect(clockVariant(14, 0.1)).toBe("day");
  });

  it("calls a third of all plays furniture, then a close race, then plain", () => {
    expect(topAlbumVariant(0.34, 315, 290)).toBe("furniture");
    expect(topAlbumVariant(0.1, 100, 85)).toBe("race");
    expect(topAlbumVariant(0.1, 100, 40)).toBe("plain");
    expect(topAlbumVariant(0.1, 100, 0)).toBe("plain");
  });

  it("reads the stars as generous, strict, or hearts only", () => {
    expect(heartsVariant([2, 5, 22, 61, 38])).toBe("generous");
    expect(heartsVariant([2, 5, 22, 61, 4])).toBe("strict");
    expect(heartsVariant([0, 0, 0, 0, 0])).toBe("heartsOnly");
  });

  it("tells the only album, a moving day, or the first of several", () => {
    expect(addedVariant(1, 1)).toBe("only");
    expect(addedVariant(12, 12)).toBe("allOneDay");
    expect(addedVariant(23, 1)).toBe("first");
  });

  it("calls the last two decades recent music", () => {
    expect(recentDecade(2020, 2027)).toBe(true);
    expect(recentDecade(2010, 2027)).toBe(true);
    expect(recentDecade(2000, 2027)).toBe(false);
  });

  it("leads with the busiest named decade, never the folded rest", () => {
    const lead = leadingDecades([
      { decade: 2020, plays: 10, percent: 10 },
      { decade: null, plays: 80, percent: 80 },
      { decade: 1990, plays: 30, percent: 30 },
    ]);
    expect(lead?.top.decade).toBe(1990);
    expect(lead?.second?.decade).toBe(2020);
  });
});

describe("describeStep", () => {
  it("opens on the plays, counting up, and says where the count starts", () => {
    const view = step("opening");
    expect(view.big).toBe("1,102 plays.");
    expect(view.count?.render(1)).toBe("1 play.");
    expect(view.data).toBe("1 January to 10 December 2027");
    const first = describeStep(storySteps(review({ since: { kind: "first", at: at(2027, 9, 12) } }), NOW)[0], 2027, ctx);
    expect(first.line).toContain("12 September");
  });

  it("names the busiest month and the quietest one", () => {
    const view = step("months");
    expect(view.big).toBe("December was loud.");
    expect(view.line).toBe("160 plays in December. January kept it down to 50.");
    expect(view.data).toBe("Busiest week: 8 March to 14 March, 90 plays");
  });

  it("names the hour and the quietest hour", () => {
    const hours = new Array<number>(24).fill(10);
    hours[5] = 0;
    const view = step("clock", review({ hours, peak_hour: 23, quiet_hour: 5 }));
    expect(view.big).toBe("Your hour is 23:00.");
    expect(view.data).toBe("Quietest hour: 05:00, no plays at all");
  });

  it("calls the top album furniture past a third of the year", () => {
    const view = step("topAlbum", review({ plays: 900 }));
    expect(view.big).toBe("Concrete Orchard.");
    expect(view.line).toContain("furniture");
    expect(view.data).toBe("Ama Ferro, 2023. All 11 tracks at least 9 times");
  });

  it("counts the repeats and the best day", () => {
    const view = step("onRepeat");
    expect(view.big).toBe("Ringroad Psalm, 58 times.");
    expect(view.line).toBe("9 of them on 3 April. We counted; we didn't ask.");
  });

  it("says About for an estimated night and names its album", () => {
    const view = step("longestNight");
    expect(view.big.startsWith("About ")).toBe(true);
    expect(view.line).toContain("Ultramarine Static took the late shift.");
  });

  it("says the night was a shift of the marathon, and the marathon's real hours", () => {
    const from = at(2027, 12, 5, 7, 22);
    const to = at(2027, 12, 6, 12, 13);
    const r = review({
      longest_night: {
        start_at: at(2027, 12, 5, 18),
        end_at: at(2027, 12, 6, 6),
        tracks: 220,
        album_id: 3,
        estimated: false,
        session_start_at: from,
        session_end_at: to,
        clipped: true,
      },
      marathon: { start_at: from, end_at: to, tracks: 531, album_id: 3, estimated: false },
    });
    expect(step("longestNight", r).line).toBe("Sunday 5 December, 18:00 to 06:00, was only the night shift. The whole run is next.");
    const marathon = step("marathon", r);
    expect(marathon.big).toBe("28 h 51 min.");
    expect(marathon.line).toContain("The sun went down and came back up");
    expect(marathon.data).toBe("Sunday 5 December, 07:22 to Monday, 12:13. 531 tracks, mostly Ultramarine Static");
  });

  it("leads with hearts, or with ratings when no heart was given", () => {
    expect(step("hearts").big).toBe("40 new hearts.");
    expect(step("hearts", review({ hearts: 0, stars: [0, 1, 2, 0, 3] })).big).toBe("6 tracks rated.");
  });

  it("counts what is left untouched on the shelf, or says none is", () => {
    expect(step("library").line).toContain("That leaves 48");
    expect(step("library", review({ albums_played: 212 })).line).toBe("Every last one. Not a dusty corner on the shelf.");
  });
});

describe("every line variant", () => {
  const day = { year: 2027, month: 4, day: 3 };
  const hours = (quiet: number) => Array.from({ length: 24 }, (_, h) => (h === 5 ? quiet : 10));
  const night = (startAt: number, endAt: number): StepSpec & { kind: "longestNight" } => ({
    kind: "longestNight",
    albumId: null,
    startAt,
    endAt,
    tracks: 40,
    estimated: false,
    run: "own",
    runStartAt: startAt,
    runEndAt: endAt,
  });
  const marathon = (startAt: number, endAt: number, albumId: number | null): StepSpec & { kind: "marathon" } => ({
    kind: "marathon",
    albumId,
    startAt,
    endAt,
    tracks: 300,
    estimated: false,
  });
  const decades = (rows: [number | null, number][]) => rows.map(([decade, percent]) => ({ decade, plays: percent, percent }));
  const SPECS: StepSpec[] = [
    { kind: "opening", plays: 1102, since: { kind: "year", at: at(2027, 1, 1) }, from: at(2027, 1, 1), to: NOW },
    { kind: "opening", plays: 1, since: { kind: "first", at: at(2027, 9, 12) }, from: at(2027, 9, 12), to: NOW },
    { kind: "opening", plays: 950, since: { kind: "reset", at: at(2027, 3, 3) }, from: at(2027, 3, 3), to: NOW },
    { kind: "months", plays: [50, 0, 160], albumIds: [], peak: 2, quiet: 0, week: { start: day, plays: 90 } },
    { kind: "months", plays: [0, 1, 0], albumIds: [], peak: 1, quiet: null, week: { start: day, plays: 1 } },
    { kind: "months", plays: [5, 1, 0], albumIds: [], peak: 0, quiet: 1, week: null },
    { kind: "clock", hours: hours(0), peak: 23, quiet: 5, lateShare: 0.34 },
    { kind: "clock", hours: hours(1), peak: 7, quiet: 5, lateShare: 0.05 },
    { kind: "clock", hours: hours(4), peak: 19, quiet: 5, lateShare: 0.1 },
    { kind: "clock", hours: hours(4), peak: 14, quiet: null, lateShare: 0.1 },
    { kind: "decades", rows: decades([[2020, 60], [2010, 30], [null, 10]]), untaggedPercent: 3 },
    { kind: "decades", rows: decades([[1970, 70], [1960, 30]]), untaggedPercent: 0 },
    { kind: "decades", rows: decades([[1990, 100]]), untaggedPercent: 0 },
    { kind: "topAlbum", albumId: 1, plays: 315, share: 0.4, runnerUp: 90, members: 11, minMemberPlays: 9 },
    { kind: "topAlbum", albumId: 1, plays: 1, share: 0.4, runnerUp: 0, members: 11, minMemberPlays: 1 },
    { kind: "topAlbum", albumId: 1, plays: 100, share: 0.1, runnerUp: 85, members: 11, minMemberPlays: 0 },
    { kind: "topAlbum", albumId: 99, plays: 1, share: 0.1, runnerUp: 0, members: 11, minMemberPlays: 0 },
    { kind: "topAlbum", albumId: 1, plays: 100, share: 0.1, runnerUp: 0, members: 11, minMemberPlays: 2 },
    { kind: "onRepeat", trackId: 8, albumId: 3, plays: 58, bestDay: day, bestDayPlays: 9 },
    { kind: "onRepeat", trackId: 8, albumId: null, plays: 1, bestDay: day, bestDayPlays: 1 },
    { ...night(at(2027, 3, 13, 21, 40), at(2027, 3, 14, 2, 55)), albumId: 3, tracks: 71, estimated: true },
    { ...night(at(2027, 3, 13, 21, 40), at(2027, 3, 13, 23, 0)), tracks: 1 },
    { ...night(at(2027, 12, 5, 18), at(2027, 12, 6, 6)), run: "marathon", runStartAt: at(2027, 12, 5, 7, 22), runEndAt: at(2027, 12, 6, 12, 13) },
    { ...night(at(2027, 6, 6, 18), at(2027, 6, 6, 19, 30)), run: "longer", runStartAt: at(2027, 6, 6, 16, 30), runEndAt: at(2027, 6, 6, 19, 30) },
    marathon(at(2027, 12, 5, 7, 22), at(2027, 12, 6, 12, 13), 3),
    marathon(at(2027, 3, 13, 21), at(2027, 3, 14, 3), null),
    marathon(at(2027, 3, 13, 8), at(2027, 3, 13, 12, 30), 3),
    marathon(at(2027, 3, 13, 9), at(2027, 3, 13, 18), 3),
    marathon(at(2027, 3, 13, 13), at(2027, 3, 13, 18), null),
    marathon(at(2027, 3, 13, 15), at(2027, 3, 14, 1), 99),
    { ...marathon(at(2027, 3, 13, 15), at(2027, 3, 13, 23), 3), tracks: 1, estimated: true },
    { kind: "hearts", hearts: 46, stars: [2, 5, 22, 61, 38], rated: 128 },
    { kind: "hearts", hearts: 1, stars: [2, 5, 22, 61, 1], rated: 1 },
    { kind: "hearts", hearts: 40, stars: [0, 0, 0, 0, 0], rated: 0 },
    { kind: "hearts", hearts: 0, stars: [0, 0, 0, 0, 1], rated: 1 },
    { kind: "hearts", hearts: 0, stars: [0, 1, 2, 0, 0], rated: 3 },
    { kind: "firstAdded", albumId: 1, createdAt: at(2027, 1, 4), sameDay: 1, albumsAdded: 1 },
    { kind: "firstAdded", albumId: 1, createdAt: at(2027, 1, 4), sameDay: 12, albumsAdded: 12 },
    { kind: "firstAdded", albumId: 1, createdAt: at(2027, 1, 4), sameDay: 1, albumsAdded: 2 },
    { kind: "firstAdded", albumId: 1, createdAt: at(2027, 1, 4), sameDay: 1, albumsAdded: 23 },
    { kind: "rediscovered", albumId: 3, backAt: at(2027, 8, 2), gapMonths: 14, monthPlays: 52 },
    { kind: "rediscovered", albumId: 3, backAt: at(2027, 8, 2), gapMonths: 1, monthPlays: 0 },
    { kind: "rediscovered", albumId: 3, backAt: at(2027, 8, 2), gapMonths: 1, monthPlays: 3 },
    { kind: "rediscovered", albumId: 3, backAt: at(2027, 8, 2), gapMonths: 6, monthPlays: 0 },
    { kind: "visualizer", visualizerKind: "ridge", plays: 120, secs: 36_000 },
    { kind: "visualizer", visualizerKind: "plugin", plays: 1, secs: 240 },
    { kind: "karaoke", plays: 31, tracks: 12, secs: 6_000 },
    { kind: "karaoke", plays: 1, tracks: 1, secs: 200 },
    { kind: "library", played: 164, total: 212 },
    { kind: "library", played: 211, total: 212 },
    { kind: "library", played: 212, total: 212 },
  ];

  for (const locale of ["en", "fr"] as const) {
    it(`renders in full in ${locale}, with every slot filled`, () => {
      const local: NoteContext = { ...ctx, t: createT(locale), locale };
      for (const spec of SPECS) {
        const view = describeStep(spec, 2027, local);
        const texts = [view.kicker, view.big, view.line, view.data ?? "", view.count?.render(1) ?? "", view.count?.render(1102) ?? ""];
        for (const text of texts) {
          expect(text, spec.kind).not.toMatch(/[{}]|TO COMPLETE/);
        }
        expect(view.kicker.length, spec.kind).toBeGreaterThan(0);
        expect(view.line.length, spec.kind).toBeGreaterThan(0);
      }
    });
  }
});
