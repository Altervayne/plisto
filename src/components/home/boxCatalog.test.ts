// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  BOX_CATALOG,
  BOX_ORDER,
  LAYOUT_FIT,
  PICKER_ORDER,
  LAYOUT_KINDS,
  SIZE_SPAN,
  boxInMode,
  boxOffered,
  LIST_SIZES,
  sectionOrder,
  seedLayout,
  visibleLayout,
} from "./boxCatalog";

// -- Type Imports --
import type { BoxSection, BoxSeed, BoxSize, BoxType } from "./boxCatalog";

describe("seedLayout", () => {
  it("seeds the organizer landing with the covers, unsorted, missing-metadata, and lyrics-missing boxes", () => {
    expect(seedLayout("organizer")).toEqual([
      { id: "lyricsMissing", type: "lyricsMissing", size: "1x1" },
      { id: "missingCovers", type: "missingCovers", size: "1x1" },
      { id: "unsortedStat", type: "unsortedStat", size: "1x1" },
      { id: "unsortedPreview", type: "unsortedPreview", size: "2x1" },
      { id: "missingMetadata", type: "missingMetadata", size: "1x1" },
    ]);
  });

  it("seeds the player landing with the play-history previews and the suggestions", () => {
    expect(seedLayout("player")).toEqual([
      { id: "spin", type: "spin", size: "2x2" },
      { id: "recentlyPlayed", type: "recentlyPlayed", size: "2x1" },
      { id: "mostPlayed", type: "mostPlayed", size: "2x1" },
      { id: "playNext", type: "playNext", size: "2x1" },
      { id: "rediscover", type: "rediscover", size: "2x1" },
      { id: "moreFromArtist", type: "moreFromArtist", size: "2x1" },
      { id: "favourites", type: "favourites", size: "2x1" },
    ]);
  });

  it("seeds the both landing with the stats, the play-history previews, and the suggestions", () => {
    expect(seedLayout("both")).toEqual([
      { id: "lyricsMissing", type: "lyricsMissing", size: "1x1" },
      { id: "spin", type: "spin", size: "2x2" },
      { id: "missingCovers", type: "missingCovers", size: "1x1" },
      { id: "unsortedStat", type: "unsortedStat", size: "1x1" },
      { id: "unsortedPreview", type: "unsortedPreview", size: "2x1" },
      { id: "recentlyPlayed", type: "recentlyPlayed", size: "2x1" },
      { id: "mostPlayed", type: "mostPlayed", size: "2x1" },
      { id: "missingMetadata", type: "missingMetadata", size: "1x1" },
      { id: "playNext", type: "playNext", size: "2x1" },
      { id: "rediscover", type: "rediscover", size: "2x1" },
      { id: "moreFromArtist", type: "moreFromArtist", size: "2x1" },
      { id: "favourites", type: "favourites", size: "2x1" },
    ]);
  });

  it("emits boxes in the catalog's placement order", () => {
    const order = seedLayout("both").map((seed) => seed.type);
    const expected = BOX_ORDER.filter((type) => boxInMode(type, "both"));
    expect(order).toEqual(expected);
  });

  it("treats the both landing as the union of the base modes", () => {
    // Every box seeds organizer or player, so the union is every box in placement order.
    expect(seedLayout("both").map((seed) => seed.type)).toEqual([...BOX_ORDER]);
  });
});

describe("SIZE_SPAN", () => {
  it("maps each authorized footprint to its column and row span", () => {
    expect(SIZE_SPAN["1x1"]).toEqual({ cols: 1, rows: 1 });
    expect(SIZE_SPAN["2x1"]).toEqual({ cols: 2, rows: 1 });
    expect(SIZE_SPAN["3x1"]).toEqual({ cols: 3, rows: 1 });
    expect(SIZE_SPAN["2x2"]).toEqual({ cols: 2, rows: 2 });
    expect(SIZE_SPAN["3x2"]).toEqual({ cols: 3, rows: 2 });
    expect(SIZE_SPAN["2x3"]).toEqual({ cols: 2, rows: 3 });
    expect(SIZE_SPAN["3x3"]).toEqual({ cols: 3, rows: 3 });
  });

  it("holds exactly the seven authorized footprints, with no 1x2 or 1x3 tower", () => {
    expect(Object.keys(SIZE_SPAN).sort()).toEqual(
      ["1x1", "2x1", "2x2", "2x3", "3x1", "3x2", "3x3"],
    );
    expect(SIZE_SPAN).not.toHaveProperty("1x2");
    expect(SIZE_SPAN).not.toHaveProperty("1x3");
  });
});

describe("BOX_CATALOG", () => {
  const authorized = new Set(Object.keys(SIZE_SPAN));

  it("draws every box's allowed sizes only from the authorized footprints", () => {
    for (const type of BOX_ORDER) {
      for (const size of BOX_CATALOG[type].allowedSizes) {
        expect(authorized.has(size)).toBe(true);
      }
    }
  });

  it("keeps every box's default size within its own allowed sizes", () => {
    for (const type of BOX_ORDER) {
      expect(BOX_CATALOG[type].allowedSizes).toContain(BOX_CATALOG[type].size);
    }
  });

  it("pins playNext to the single wide footprint", () => {
    expect(BOX_CATALOG.playNext.allowedSizes).toEqual<BoxSize[]>(["2x1"]);
  });

  it("seeds the favourites box in the player mode only, at the list size, resizing like the other lists", () => {
    expect(boxInMode("favourites", "player")).toBe(true);
    expect(boxInMode("favourites", "organizer")).toBe(false);
    expect(BOX_CATALOG.favourites.size).toBe("2x1");
    expect(BOX_CATALOG.favourites.allowedSizes).toEqual(BOX_CATALOG.mostPlayed.allowedSizes);
  });

  it("seeds lyrics missing in the organizer and both landings only, as one cell", () => {
    expect(boxInMode("lyricsMissing", "organizer")).toBe(true);
    expect(boxInMode("lyricsMissing", "both")).toBe(true);
    expect(boxInMode("lyricsMissing", "player")).toBe(false);
    expect(BOX_CATALOG.lyricsMissing.size).toBe("1x1");
    expect(seedLayout("player").map((seed) => seed.type)).not.toContain("lyricsMissing");
  });

  it("places Spin an album in Player only, at 2x2 or 3x2, leading the Player seed", () => {
    expect(BOX_CATALOG.spin.allowedSizes).toEqual<BoxSize[]>(["2x2", "3x2"]);
    expect(BOX_CATALOG.spin.section).toBe("listening");
    expect(boxInMode("spin", "player")).toBe(true);
    expect(boxInMode("spin", "organizer")).toBe(false);
    expect(boxOffered("spin", "organizer")).toBe(false);
    expect(seedLayout("player")[0]).toEqual({ id: "spin", type: "spin", size: "2x2" });
    expect(seedLayout("both")[0].type).toBe("lyricsMissing");
  });

  it("pins each stat box to the single cell", () => {
    const stats: BoxType[] = ["missingCovers", "unsortedStat", "missingMetadata", "lyricsMissing"];
    for (const type of stats) {
      expect(BOX_CATALOG[type].allowedSizes).toEqual<BoxSize[]>(["1x1"]);
    }
  });
});

describe("sections", () => {
  /** The types a mode's picker lists under a section, in catalog order. */
  const listed = (section: BoxSection, mode: "player" | "organizer" | "both") =>
    BOX_ORDER.filter((type) => BOX_CATALOG[type].section === section && boxInMode(type, mode));

  it("files every existing box under its section", () => {
    const expected: Record<BoxType, BoxSection> = {
      playNext: "listening",
      recentlyPlayed: "listening",
      mostPlayed: "listening",
      rediscover: "listening",
      recentlyAdded: "library",
      moreFromArtist: "listening",
      favourites: "library",
      lyricsMissing: "organizer",
      missingCovers: "organizer",
      unsortedStat: "organizer",
      unsortedPreview: "organizer",
      missingMetadata: "organizer",
      pinned: "yours",
      spin: "listening",
      spotlight: "yours",
      yearReview: "listening",
      onThisDay: "listening",
    };
    for (const type of BOX_ORDER) expect(BOX_CATALOG[type].section).toBe(expected[type]);
  });

  it("leads Organizer mode with its own section and drops Listening", () => {
    expect(sectionOrder("organizer")).toEqual(["organizer", "library", "yours"]);
  });

  it("lists every section in Player and Both, Organizer last", () => {
    expect(sectionOrder("player")).toEqual(["listening", "library", "yours", "organizer"]);
    expect(sectionOrder("both")).toEqual(["listening", "library", "yours", "organizer"]);
  });

  it("puts Lyrics missing first in the Organizer section", () => {
    expect(listed("organizer", "organizer")[0]).toBe("lyricsMissing");
    expect(listed("organizer", "both")[0]).toBe("lyricsMissing");
  });

  it("offers no Organizer box in Player mode and no Listening box in Organizer mode", () => {
    expect(listed("organizer", "player")).toEqual([]);
    expect(listed("listening", "organizer")).toEqual([]);
  });

  it("covers every box a mode offers with one of its sections", () => {
    for (const mode of ["player", "organizer", "both"] as const) {
      const offered = BOX_ORDER.filter((type) => boxInMode(type, mode));
      const sectioned = sectionOrder(mode).flatMap((section) => listed(section, mode));
      expect([...sectioned].sort()).toEqual([...offered].sort());
    }
  });
});

describe("layouts", () => {
  it("offers Feature, Cards and List on every list box, and none elsewhere", () => {
    const withLayouts: BoxType[] = ["recentlyPlayed", "mostPlayed", "rediscover", "moreFromArtist", "unsortedPreview", "favourites"];
    for (const type of BOX_ORDER) {
      expect(BOX_CATALOG[type].layouts ?? []).toEqual(withLayouts.includes(type) ? LAYOUT_KINDS : []);
    }
  });

  it("fits each layout to an allowed footprint of every box that offers it", () => {
    expect(LAYOUT_FIT).toEqual({ feature: "2x2", cards: "3x1", list: "2x3" });
    for (const type of BOX_ORDER) {
      for (const kind of BOX_CATALOG[type].layouts ?? []) {
        expect(BOX_CATALOG[type].allowedSizes).toContain(LAYOUT_FIT[kind]);
      }
    }
  });
});

describe("seeds", () => {
  it("seeds every existing box, giving each its type as its id", () => {
    for (const type of BOX_ORDER) expect(BOX_CATALOG[type].seeds).not.toBe(false);
    for (const seed of seedLayout("both")) expect(seed.id).toBe(seed.type);
  });

  it("marks no existing box multi-instance", () => {
    for (const type of BOX_ORDER) expect(BOX_CATALOG[type].multi).toBeFalsy();
  });
});

describe("picker visibility", () => {
  it("offers Favourites in Organizer without seeding it into an Organizer or Player-only layout", () => {
    expect(boxOffered("favourites", "organizer")).toBe(true);
    expect(boxOffered("favourites", "player")).toBe(true);
    expect(seedLayout("organizer").map((seed) => seed.type)).not.toContain("favourites");
    expect(boxInMode("favourites", "organizer")).toBe(false);
  });

  it("offers every other box exactly where it seeds", () => {
    for (const type of BOX_ORDER) {
      if (type === "favourites") continue;
      for (const mode of ["player", "organizer", "both"] as const) {
        expect(boxOffered(type, mode)).toBe(boxInMode(type, mode));
      }
    }
  });

  it("orders every box once for the picker", () => {
    expect([...PICKER_ORDER].sort()).toEqual(Object.keys(BOX_CATALOG).sort());
  });
});

describe("Rediscover and Recently added", () => {
  it("seeds Rediscover for Player only, and Recently added into no landing", () => {
    expect(seedLayout("player").map((seed) => seed.type)).toContain("rediscover");
    expect(seedLayout("organizer").map((seed) => seed.type)).not.toContain("rediscover");
    for (const mode of ["player", "organizer", "both"] as const) {
      expect(seedLayout(mode).map((seed) => seed.type)).not.toContain("recentlyAdded");
    }
  });

  it("offers Recently added in both modes and Rediscover in Player", () => {
    expect(boxOffered("recentlyAdded", "player")).toBe(true);
    expect(boxOffered("recentlyAdded", "organizer")).toBe(true);
    expect(boxOffered("rediscover", "organizer")).toBe(false);
  });

  it("gives both every layout and every list size", () => {
    for (const type of ["rediscover", "recentlyAdded"] as const) {
      expect(BOX_CATALOG[type].layouts).toEqual(LAYOUT_KINDS);
      expect(BOX_CATALOG[type].allowedSizes).toEqual(LIST_SIZES);
    }
  });
});

describe("Year review and On this day", () => {
  it("never seeds either box into a landing", () => {
    for (const mode of ["player", "organizer", "both"] as const) {
      const types = seedLayout(mode).map((seed) => seed.type);
      expect(types).not.toContain("yearReview");
      expect(types).not.toContain("onThisDay");
    }
  });

  it("sizes the year box 2x2 resizable to 3x2 and On this day 2x1 resizable to 2x2", () => {
    expect(BOX_CATALOG.yearReview).toMatchObject({ size: "2x2", allowedSizes: ["2x2", "3x2"] });
    expect(BOX_CATALOG.onThisDay).toMatchObject({ size: "2x1", allowedSizes: ["2x1", "2x2"] });
  });

  it("offers both in Player and Both, neither in Organizer", () => {
    for (const type of ["yearReview", "onThisDay"] as const) {
      expect(boxOffered(type, "player")).toBe(true);
      expect(boxOffered(type, "both")).toBe(true);
      expect(boxOffered(type, "organizer")).toBe(false);
    }
  });

  it("dates only the year box", () => {
    expect(BOX_CATALOG.yearReview.offered?.(new Date(2026, 11, 2))).toBe(true);
    expect(BOX_CATALOG.yearReview.offered?.(new Date(2026, 6, 2))).toBe(false);
    expect(BOX_CATALOG.onThisDay.offered).toBeUndefined();
  });
});

describe("visibleLayout", () => {
  const layout: BoxSeed[] = [
    { id: "playNext", type: "playNext", size: "2x1" },
    { id: "yearReview", type: "yearReview", size: "2x2" },
    { id: "onThisDay", type: "onThisDay", size: "2x1" },
  ];

  it("hands the layout over whole while Year in Plisto is on", () => {
    expect(visibleLayout(layout, true)).toEqual(layout);
  });

  it("drops only the year box while it is off, and leaves the saved layout alone", () => {
    expect(visibleLayout(layout, false).map((box) => box.type)).toEqual(["playNext", "onThisDay"]);
    expect(layout).toHaveLength(3);
  });

  it("keeps a placed year box after the season", () => {
    expect(visibleLayout(layout, true).some((box) => box.type === "yearReview")).toBe(true);
  });
});
