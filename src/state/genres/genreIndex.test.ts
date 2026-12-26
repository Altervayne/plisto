// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { indexSteps, markOf, marksOf, searchGenres, sortGenres } from "./genreIndex";
import { genreRows, LIBRARY_ROWS } from "./genreLibrary.fixture";

const found = (query: string, ...names: string[]) =>
  searchGenres(genreRows(...names.map((n) => `${n}:1`)), query).map((g) => g.name);

describe("the index order", () => {
  it("goes by tracks, then by name", () => {
    expect(sortGenres(genreRows("Zouk:5", "Ébène:5", "Fado:5", "Rock:90"), "tracks").map((g) => g.name)).toEqual([
      "Rock", "Ébène", "Fado", "Zouk",
    ]);
  });

  it("files accents under their letter and everything else under #, first", () => {
    const steps = indexSteps(genreRows("Zouk:1", "\u042d\u043b\u0435\u043a\u0442\u0440\u043e:1", "Éthio-jazz:1", "2-Step:1", "(Emo):1"), "name");
    expect(steps.map((s) => s.mark)).toEqual(["#", "E", "Z"]);
    expect(steps[0].genres).toHaveLength(2);
    expect(steps[1].genres).toHaveLength(2);
  });

  it.each([[2841, "1000+"], [1000, "1000+"], [999, "100+"], [99, "10+"], [9, "3+"], [2, "1-2"], [1, "1-2"], [0, "0"]])(
    "puts %i tracks under %s",
    (n, mark) => expect(markOf(genreRows(`Rock:${n}`)[0], "tracks")).toBe(mark),
  );

  it("gives one run per mark, in rail order, with every genre once", () => {
    for (const sort of ["tracks", "name"] as const) {
      const steps = indexSteps(LIBRARY_ROWS, sort);
      const marks = steps.map((s) => s.mark);
      expect(marks).toEqual(marksOf(sort).filter((m) => marks.includes(m)));
      expect(steps.flatMap((s) => s.genres)).toEqual(sortGenres(LIBRARY_ROWS, sort));
    }
  });
});

describe("searchGenres", () => {
  it("finds a name however it is spelled", () => {
    expect(found("hiphop", "Hip-Hop", "Trip Hop")).toEqual(["Hip-Hop"]);
    expect(found("variete", "Variété française", "Rock")).toEqual(["Variété française"]);
    expect(found("rnb", "R&B", "Rock")).toEqual(["R&B"]);
    expect(found("\u0434\u0436\u0430\u0437", "\u0414\u0436\u0430\u0437", "Rock")).toEqual(["\u0414\u0436\u0430\u0437"]);
  });

  it("does not match every n when a connecting word is typed", () => {
    expect(found("and", "Piano", "Drum and Bass", "Punk")).toEqual(["Drum and Bass"]);
    expect(found("&", "Piano", "R&B")).toEqual(["R&B"]);
  });

  it("finds everything for a blank query and nothing for unmatched symbols", () => {
    expect(found("  ", "Rock", "Pop")).toEqual(["Rock", "Pop"]);
    expect(found("?", "Rock", "Pop")).toEqual([]);
  });
});
