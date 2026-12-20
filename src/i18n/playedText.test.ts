// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { addedText, dayText, lastPlayedText, recentDayText } from "./playedText";
import { createT } from "./index";

const en = createT("en");
const fr = createT("fr");

/** Unix seconds of a local date, so the month a line names is the local one. */
const secs = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime() / 1000;
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

describe("lastPlayedText", () => {
  const now = at(2026, 11, 29);

  it("names the month alone up to 9 months back", () => {
    expect(lastPlayedText(en, "en", secs(2026, 3, 4), now)).toBe("last played in March");
    expect(lastPlayedText(en, "en", secs(2026, 2, 4), now)).toBe("last played in February");
  });

  it("adds the year from 10 months back", () => {
    expect(lastPlayedText(en, "en", secs(2026, 1, 20), now)).toBe("last played in January 2026");
    expect(lastPlayedText(en, "en", secs(2025, 10, 2), now)).toBe("last played in October 2025");
  });

  it("counts across the January wrap", () => {
    const january = at(2027, 1, 15);
    expect(lastPlayedText(en, "en", secs(2026, 4, 1), january)).toBe("last played in April");
    expect(lastPlayedText(en, "en", secs(2026, 3, 31), january)).toBe("last played in March 2026");
    expect(lastPlayedText(en, "en", secs(2026, 12, 20), january)).toBe("last played in December");
  });

  it("keeps French month names in lower case", () => {
    expect(lastPlayedText(fr, "fr", secs(2026, 3, 4), now)).toBe("dernière écoute en mars");
    expect(lastPlayedText(fr, "fr", secs(2026, 1, 20), now)).toMatch(/ en janvier 2026$/);
  });
});

describe("addedText", () => {
  const now = at(2026, 11, 29);

  it("reads today and yesterday by calendar day", () => {
    expect(addedText(en, "en", secs(2026, 11, 29), now)).toBe("Added today");
    expect(addedText(en, "en", secs(2026, 11, 28), now)).toBe("Added yesterday");
  });

  it("reads an older day as a short date", () => {
    expect(addedText(en, "en", secs(2026, 11, 26), now)).toBe("Added Nov 26");
  });

  it("carries the year when it is not this one", () => {
    expect(addedText(en, "en", secs(2025, 11, 26), now)).toBe("Added Nov 26, 2025");
  });

  it("rolls yesterday across a month edge", () => {
    expect(addedText(en, "en", secs(2026, 11, 30), at(2026, 12, 1))).toBe("Added yesterday");
  });

  it("words the French lines", () => {
    expect(addedText(fr, "fr", secs(2026, 11, 29), now)).toBe("Ajoutée aujourd'hui");
  });
});

describe("dayText", () => {
  it("writes the day first in both languages", () => {
    expect(dayText("en", secs(2024, 3, 14))).toBe("14 Mar 2024");
    expect(dayText("fr", secs(2024, 3, 14))).toBe("14 mars 2024");
  });
});

describe("recentDayText", () => {
  const now = at(2026, 12, 20);

  it("names the weekday within the last week", () => {
    expect(recentDayText("en", secs(2026, 12, 17), now)).toBe("Thursday");
    expect(recentDayText("fr", secs(2026, 12, 17), now)).toBe("jeudi");
    expect(recentDayText("en", secs(2026, 12, 14), now)).toBe("Monday");
  });

  it("dates anything older", () => {
    expect(recentDayText("en", secs(2026, 12, 13), now)).toBe("13 Dec 2026");
  });
});
