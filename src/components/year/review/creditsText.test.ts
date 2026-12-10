// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { creditsOf } from "./creditsText";

// -- State Imports --
import { reviewPage } from "../../../state/year/reviewModel";
import { at, noPlays, review } from "../../../state/year/reviewFixtures";

// -- i18n Imports --
import { createT } from "../../../i18n";

const t = createT("en");
const NOW = at(2027, 12, 10);
const credits = (r: ReturnType<typeof review>) => creditsOf(reviewPage(r, NOW), t, "en");

describe("creditsOf", () => {
  it("reads a full year with no Since line", () => {
    const c = credits(review({ listened_secs: 71 * 3600 }));
    expect(c.big).toBe("1,102 plays");
    expect(c.lines).toEqual(["About 71 hours of music", "164 albums played at least once"]);
    expect(c.liner).toContain("one bar a month");
  });

  it("opens a first year with the first play and explains the stubs", () => {
    const c = credits(review({ since: { kind: "first", at: at(2027, 9, 12) } }));
    expect(c.lines[0]).toMatch(/^Since 12 September, your first play here$/);
    expect(c.liner).toContain("started counting your plays on 12 September");
  });

  it("opens a reset year with the reset and says hearts keep the whole year", () => {
    const c = credits(review({ since: { kind: "reset", at: at(2027, 3, 3) } }));
    expect(c.lines[0]).toBe("Since 3 March, when you reset your play history");
    expect(c.liner).toContain("Hearts, stars and added albums");
  });

  it("calls a quiet whole year thin", () => {
    expect(credits(review({ plays: 37 })).liner).toBe("A quiet 2027. Next December's record has twelve bars to fill.");
  });

  it("drops the time line when nothing was heard and says exact time without About", () => {
    expect(credits(review({ listened_secs: 0 })).lines).not.toContain(expect.stringContaining("of music"));
    expect(credits(review({ listened_secs: 5 * 3600, listened_exact: true })).lines[0]).toBe("5 hours of music");
  });

  it("seals a year with no plays and counts the library", () => {
    const c = credits({ ...noPlays(), albums_total: 212 });
    expect(c.big).toBe("No plays in 2027");
    expect(c.lines).toEqual(["212 albums in your library"]);
    expect(c.fine).toContain("still sealed");
    expect(c.liner).toBeNull();
  });
});
