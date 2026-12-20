// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { sleeveHistory, starsAverage } from "./sleeveHistory";
import { createT } from "../../../../i18n";

const en = createT("en");
const fr = createT("fr");

/** Unix seconds of a local date at noon. */
const secs = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime() / 1000;
const now = new Date(2026, 11, 20, 12).getTime();

const rated = (favourite: boolean, stars: number) => ({ favourite, stars });

const played = {
  added_at: secs(2024, 3, 14),
  first_played_at: secs(2024, 3, 16),
  last_played_at: secs(2026, 12, 17),
  plays: 23,
};

describe("sleeveHistory", () => {
  it("writes a full history in page order", () => {
    const ratings = [rated(true, 5), rated(true, 4), rated(false, 4), rated(false, 0)];
    const view = sleeveHistory({ history: played, filedAt: 0, ratings, t: en, locale: "en", nowMs: now });
    expect(view.never).toBe(false);
    expect(view.rows.map((r) => [r.label, r.value])).toEqual([
      ["Added", "14 Mar 2024"],
      ["First played", "16 Mar 2024"],
      ["Played", "23 times"],
      ["Hearts", "2 of 4"],
      ["Stars", "4.3 average"],
      ["Last played", "Thursday"],
    ]);
  });

  it("writes French dates and numbers", () => {
    const view = sleeveHistory({ history: played, filedAt: 0, ratings: [rated(false, 4), rated(false, 5)], t: fr, locale: "fr", nowMs: now });
    expect(view.rows.map((r) => r.value)).toEqual(["14 mars 2024", "16 mars 2024", "23 fois", "4,5 en moyenne", "jeudi"]);
  });

  it("reads a never played album as the kind sentence over its added date", () => {
    const history = { added_at: secs(2026, 12, 5), first_played_at: null, last_played_at: null, plays: 0 };
    const view = sleeveHistory({ history, filedAt: 0, ratings: [rated(false, 0)], t: en, locale: "en", nowMs: now });
    expect(view.never).toBe(true);
    expect(view.rows).toEqual([{ key: "added", label: "Added", value: "5 Dec 2026" }]);
  });

  it("falls back to the filing date when no track carries an added date", () => {
    const history = { added_at: null, first_played_at: null, last_played_at: null, plays: 0 };
    const view = sleeveHistory({ history, filedAt: secs(2023, 1, 9), ratings: [], t: en, locale: "en", nowMs: now });
    expect(view.rows[0].value).toBe("9 Jan 2023");
  });

  it("leaves out the listen count when no day reached a listen", () => {
    const history = { ...played, plays: 0 };
    const view = sleeveHistory({ history, filedAt: 0, ratings: [], t: en, locale: "en", nowMs: now });
    expect(view.never).toBe(false);
    expect(view.rows.map((r) => r.key)).toEqual(["added", "firstPlayed", "lastPlayed"]);
  });

  it("dates a last play older than a week", () => {
    const history = { ...played, last_played_at: secs(2026, 12, 10) };
    const view = sleeveHistory({ history, filedAt: 0, ratings: [], t: en, locale: "en", nowMs: now });
    expect(view.rows[view.rows.length - 1].value).toBe("10 Dec 2026");
  });

  it("shows only hearts and stars until the log answers", () => {
    const view = sleeveHistory({ history: null, filedAt: 0, ratings: [rated(true, 3)], t: en, locale: "en", nowMs: now });
    expect(view.never).toBe(false);
    expect(view.rows.map((r) => r.key)).toEqual(["hearts", "stars"]);
  });

  it("names a single play in the singular", () => {
    const view = sleeveHistory({ history: { ...played, plays: 1 }, filedAt: 0, ratings: [], t: en, locale: "en", nowMs: now });
    expect(view.rows.find((r) => r.key === "played")?.value).toBe("1 time");
  });
});

describe("starsAverage", () => {
  it("averages the rated members to one decimal", () => {
    expect(starsAverage([rated(false, 5), rated(false, 4), rated(false, 4)])).toBe(4.3);
  });

  it("ignores unrated members and is null when none is rated", () => {
    expect(starsAverage([rated(false, 0), rated(false, 3)])).toBe(3);
    expect(starsAverage([rated(true, 0)])).toBeNull();
  });
});
