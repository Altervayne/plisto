// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  RECENT_LIMIT,
  buildSections,
  coverSeed,
  firstCover,
  parseIdList,
  pushRecentCover,
  stepFocus,
  tileCount,
  toggleFavourite,
} from "./pickerModel";

// -- Type Imports --
import type { PickerSection, PickerStyle } from "./pickerModel";

const styles: PickerStyle[] = [
  { id: "afterhours", covers: [{ id: "a1", name: "Neon Rain" }, { id: "a2", name: "Last Tram" }] },
  { id: "ink", covers: [{ id: "i1", name: "Brush" }, { id: "i2", name: "Wash" }, { id: "i3", name: "Seal" }] },
];
const text = (id: string) =>
  id === "afterhours"
    ? { name: "Apres minuit", blurb: "Neons et nuits en ville" }
    : { name: "L'encrier", blurb: "Pinceau et encre noire" };

const base = { styles, styleText: text, rail: "all", query: "", favourites: [], recents: [] };

describe("buildSections", () => {
  it("lists every style in order, with recents on top when there are some", () => {
    const sections = buildSections({ ...base, recents: ["i2"] });
    expect(sections.map((s) => s.id)).toEqual(["recent", "afterhours", "ink"]);
    expect(buildSections(base).map((s) => s.id)).toEqual(["afterhours", "ink"]);
  });

  it("shows only the list on the Favourites and Recently used rails, even when it is empty", () => {
    expect(buildSections({ ...base, rail: "fav", favourites: ["a2", "i1"] })).toEqual([
      { id: "fav", kind: "fav", coverIds: ["a2", "i1"] },
    ]);
    expect(buildSections({ ...base, rail: "recent" })[0].coverIds).toEqual([]);
  });

  it("keeps the whole wall on a style rail", () => {
    expect(buildSections({ ...base, rail: "ink" }).map((s) => s.id)).toEqual(["afterhours", "ink"]);
  });

  it("matches the cover name, the style name and the style blurb, accents folded", () => {
    expect(tileCount(buildSections({ ...base, query: "rain" }))).toBe(1);
    expect(buildSections({ ...base, query: "encrier" }).map((s) => s.id)).toEqual(["ink"]);
    expect(buildSections({ ...base, query: "nuit" }).map((s) => s.id)).toEqual(["afterhours"]);
    expect(buildSections({ ...base, query: "minuit last" })[0].coverIds).toEqual(["a2"]);
  });

  it("searches the whole library from any rail and drops the recents", () => {
    const sections = buildSections({ ...base, rail: "fav", favourites: ["a1"], recents: ["i1"], query: "wash" });
    expect(sections).toEqual([{ id: "ink", kind: "style", coverIds: ["i2"] }]);
  });

  it("gives no section for a query nothing matches", () => {
    expect(buildSections({ ...base, query: "zebra" })).toEqual([]);
  });
});

describe("stepFocus", () => {
  const grid: PickerSection[] = [
    { id: "s1", kind: "style", coverIds: ["a", "b", "c", "d", "e", "f", "g"] },
    { id: "s2", kind: "style", coverIds: ["h", "i", "j"] },
  ];

  it("walks reading order across sections", () => {
    expect(stepFocus(grid, "c", "ArrowRight", 3)).toBe("d");
    expect(stepFocus(grid, "g", "ArrowRight", 3)).toBe("h");
    expect(stepFocus(grid, "h", "ArrowLeft", 3)).toBe("g");
    expect(stepFocus(grid, "a", "ArrowLeft", 3)).toBe("a");
    expect(stepFocus(grid, "j", "ArrowRight", 3)).toBe("j");
  });

  it("moves by rows inside a section and keeps the column across sections", () => {
    expect(stepFocus(grid, "b", "ArrowDown", 3)).toBe("e");
    expect(stepFocus(grid, "e", "ArrowUp", 3)).toBe("b");
    expect(stepFocus(grid, "e", "ArrowDown", 3)).toBe("g");
    expect(stepFocus(grid, "g", "ArrowDown", 3)).toBe("h");
    expect(stepFocus(grid, "i", "ArrowUp", 3)).toBe("g");
    expect(stepFocus(grid, "j", "ArrowDown", 3)).toBe("j");
    expect(stepFocus(grid, "a", "ArrowUp", 3)).toBe("a");
  });

  it("falls to the first tile when nothing, or something off the wall, is focused", () => {
    expect(stepFocus(grid, null, "ArrowDown", 3)).toBe("a");
    expect(stepFocus(grid, "zz", "ArrowLeft", 3)).toBe("a");
    expect(stepFocus([], "a", "ArrowDown", 3)).toBeNull();
    expect(firstCover(grid)).toBe("a");
  });
});

describe("the stored lists", () => {
  const known = (id: string) => id !== "gone";

  it("parses only known, unique ids and survives garbage", () => {
    expect(parseIdList('["a","gone","a","b",3]', known)).toEqual(["a", "b"]);
    expect(parseIdList("not json", known)).toEqual([]);
    expect(parseIdList('{"a":1}', known)).toEqual([]);
    expect(parseIdList(null, known)).toEqual([]);
    expect(parseIdList('["a","b","c"]', known, 2)).toEqual(["a", "b"]);
  });

  it("stars in order and unstars on a second toggle", () => {
    expect(toggleFavourite(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleFavourite(["a", "b"], "a")).toEqual(["b"]);
  });

  it("moves a reused cover to the front and caps the recents", () => {
    expect(pushRecentCover(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
    const full = Array.from({ length: RECENT_LIMIT }, (_, i) => `x${i}`);
    const next = pushRecentCover(full, "new");
    expect(next).toHaveLength(RECENT_LIMIT);
    expect(next[0]).toBe("new");
    expect(next).not.toContain(`x${RECENT_LIMIT - 1}`);
  });
});

describe("coverSeed", () => {
  it("seeds a single like its album row and every other kind by its own id", () => {
    expect(coverSeed("single", 4)).toBe("album:4");
    expect(coverSeed("album", 4)).toBe("album:4");
    expect(coverSeed("track", 9)).toBe("track:9");
    expect(coverSeed("folder", "d:\\music")).toBe("folder:d:\\music");
  });
});
