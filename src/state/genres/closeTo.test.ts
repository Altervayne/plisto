// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { closeTo, pickerSections } from "./closeTo";
import { genreRows, LIBRARY_ROWS } from "./genreLibrary.fixture";

// -- Type Imports --
import type { GenreRow } from "../../types";

const names = (list: GenreRow[]) => list.map((g) => g.name);
const idOf = (name: string) => LIBRARY_ROWS.find((g) => g.name === name)?.id ?? -1;
const close = (a: string, b: string) => closeTo(1, genreRows(`${a}:2`, `${b}:1`)).length === 1;

describe("closeTo", () => {
  it("ranks spellings, then near spellings, then names inside, then names around", () => {
    const genres = genreRows("Deep House:5", "Electro Deep House:99", "House:50", "Deep-House:1", "Deep Housse:2", "Jazz:80");
    expect(names(closeTo(1, genres))).toEqual(["Deep-House", "Deep Housse", "House", "Electro Deep House"]);
  });

  it.each([
    ["Hip-Hop", "hiphop"],
    ["R&B", "R'n'B"],
    ["Alternative Rock", "Rock Alternative"],
    ["Psychedelic Rock", "Psychadelic Rock"],
    ["Rock", "Rocck"],
    ["Rap français", "Rap Français (FR)"],
  ])("puts %s and %s together", (a, b) => expect(close(a, b)).toBe(true));

  it.each([
    ["R&B", "Rock & Roll"],
    ["Blues", "Blue"],
    ["Post-Rock", "Post-Punk"],
    ["Punk Rock", "Funk Rock"],
    ["Garage", "Grunge"],
    ["1980s Rock", "1990s Rock"],
    // Two Cyrillic names, then two in katakana.
    ["\u0420\u0443\u0441\u0441\u043a\u0438\u0439 \u0440\u043e\u043a", "\u0420\u0443\u0441\u0441\u043a\u0438\u0439 \u0440\u044d\u043f"],
    ["\u30b8\u30e3\u30ba", "\u30ed\u30c3\u30af"],
  ])("keeps %s and %s apart", (a, b) => expect(close(a, b)).toBe(false));

  it("never offers junk, nor a name with no letters", () => {
    expect(closeTo(1, genreRows("Track:5", "Track 01:3", "?!:2"))).toEqual([]);
  });

  it("finds nothing for a genre that is gone", () => {
    expect(closeTo(9, genreRows("Rock:5", "Hard Rock:3"))).toEqual([]);
  });
});

describe("pickerSections", () => {
  it("offers eight at most: the close names, then the most used", () => {
    const sections = pickerSections(idOf("Hip Hop"), LIBRARY_ROWS);
    expect(sections.map((s) => s.kind)).toEqual(["close", "most"]);
    expect(names(sections[0].genres)).toEqual(["Hip-Hop", "hiphop", "Rap & Hip-Hop", "Hip-Hop/Rap"]);
    expect(names(sections[1].genres)).toEqual(["Rock", "Electronic", "Pop", "Jazz"]);
  });

  it("answers a query with names that start with it first, without the genre itself", () => {
    const [found] = pickerSections(idOf("Rock"), LIBRARY_ROWS, "rock");
    expect(found.kind).toBe("found");
    expect(found.genres).toHaveLength(8);
    expect(names(found.genres).slice(0, 2)).toEqual(["Rock & Roll", "Rock Alternative"]);
    expect(pickerSections(idOf("Rock"), LIBRARY_ROWS, "zzz")).toEqual([]);
  });
});
