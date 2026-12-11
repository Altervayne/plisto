// -- Library Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { coverTotal, coverlessKinds, joinParts, noArtCount, toggleStyle } from "./coverLibraryModel";

const order = ["session", "quiet", "riso", "ink"];

describe("toggleStyle", () => {
  it("adds a style in catalog order", () => {
    expect(toggleStyle(["riso"], "session", order)).toEqual(["session", "riso"]);
  });

  it("removes a chosen style", () => {
    expect(toggleStyle(["session", "riso"], "session", order)).toEqual(["riso"]);
  });

  it("keeps the last chosen style", () => {
    expect(toggleStyle(["riso"], "riso", order)).toEqual(["riso"]);
  });
});

describe("coverTotal", () => {
  it("adds the covers of the chosen styles", () => {
    const sizes = new Map([["session", 14], ["riso", 20]]);
    expect(coverTotal(["session", "riso", "ghost"], sizes)).toBe(34);
  });
});

describe("no-art list", () => {
  const summary = { albums: 37, singles: 0, tracks: 210, samples: [] };

  it("lists only the kinds that have items", () => {
    expect(coverlessKinds(summary)).toEqual([
      { kind: "albums", n: 37 },
      { kind: "tracks", n: 210 },
    ]);
  });

  it("counts a lone kind by its own number and a list as many", () => {
    expect(noArtCount([{ n: 1 }])).toBe(1);
    expect(noArtCount([{ n: 37 }])).toBe(37);
    expect(noArtCount([{ n: 1 }, { n: 1 }])).toBe(2);
  });

  it("joins the parts as a sentence in the locale", () => {
    expect(joinParts(["37 albums", "12 singles", "210 tracks"], "en")).toBe("37 albums, 12 singles and 210 tracks");
    expect(joinParts(["37 albums", "12 singles", "210 tracks"], "fr")).toBe("37 albums, 12 singles et 210 tracks");
  });
});
