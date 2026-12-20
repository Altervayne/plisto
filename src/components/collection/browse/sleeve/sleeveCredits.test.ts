// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { composerList, sleeveCredits } from "./sleeveCredits";
import { createT } from "../../../../i18n";

const en = createT("en");
const fr = createT("fr");

const credits = (composers: string[], labels: string[]) => ({ composers, labels, unread: 0 });

describe("sleeveCredits", () => {
  it("lists artist, composer, genre and label in page order", () => {
    const rows = sleeveCredits({
      artist: "Marlow Reed",
      genre: "Indie folk",
      credits: credits(["M. Reed", "J. Okafor"], ["Tideline Records"]),
      pending: false,
      t: en,
    });
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Artist", "Marlow Reed"],
      ["Composer", "M. Reed, J. Okafor"],
      ["Genre", "Indie folk"],
      ["Label", "Tideline Records"],
    ]);
  });

  it("hides each row that has nothing to say", () => {
    const rows = sleeveCredits({ artist: null, genre: "Ambient", credits: credits([], []), pending: false, t: en });
    expect(rows.map((r) => r.key)).toEqual(["genre"]);
  });

  it("holds the file rows open while the files are read", () => {
    const rows = sleeveCredits({ artist: "Ines Valcourt", genre: null, credits: null, pending: true, t: en });
    expect(rows).toEqual([
      { key: "artist", label: "Artist", value: "Ines Valcourt" },
      { key: "composer", label: "Composer", value: null },
      { key: "label", label: "Label", value: null },
    ]);
  });

  it("drops the file rows after a failed read", () => {
    const rows = sleeveCredits({ artist: "Ines Valcourt", genre: null, credits: null, pending: false, t: en });
    expect(rows.map((r) => r.key)).toEqual(["artist"]);
  });
});

describe("composerList", () => {
  it("names up to three composers", () => {
    expect(composerList(["A", "B", "C"], en)).toBe("A, B, C");
  });

  it("counts the rest past three", () => {
    expect(composerList(["A", "B", "C", "D", "E"], en)).toBe("A, B, C and 2 more");
    expect(composerList(["A", "B", "C", "D"], fr)).toBe("A, B, C et 1 autre");
    expect(composerList(["A", "B", "C", "D", "E"], fr)).toBe("A, B, C et 2 autres");
  });
});
