// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { describeStep } from "./storyLines";
import { addedVariant, clockVariant, heartsVariant, leadingDecades, recentDecade, topAlbumVariant } from "./storyVariants";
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

  it("leads with hearts, or with ratings when no heart was given", () => {
    expect(step("hearts").big).toBe("40 new hearts.");
    expect(step("hearts", review({ hearts: 0, stars: [0, 1, 2, 0, 3] })).big).toBe("6 tracks rated.");
  });

  it("counts what is left untouched on the shelf, or says none is", () => {
    expect(step("library").line).toContain("That leaves 48");
    expect(step("library", review({ albums_played: 212 })).line).toBe("Every last one. Not a dusty corner on the shelf.");
  });
});
