// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  availableItems,
  chipStates,
  defaultShape,
  effectivePicks,
  EXPORT_ITEMS,
  LAYOUT_LIMITS,
  parseExportChoices,
  safeFileName,
  serializeExportChoices,
  toggleItem,
} from "./exportChoices";
import type { ExportItem } from "./exportChoices";

import { STEP_ORDER, storyKinds } from "../story/storySteps";

// -- State Imports --
import { noPlays, review } from "../../../state/year/reviewFixtures";

// -- i18n Imports --
import { createT } from "../../../i18n";

const all = new Set<ExportItem>(EXPORT_ITEMS);

describe("parseExportChoices", () => {
  it("starts from the defaults when nothing is stored or the value is malformed", () => {
    for (const raw of [undefined, "", "not json", "[1,2]", "null"]) {
      const choices = parseExportChoices(raw);
      expect(choices.layout).toBe("liner");
      expect(choices.picks).toEqual({ liner: null, chart: null, grid: null });
      expect(choices.shapes).toEqual({ liner: "tall", chart: "tall", grid: "square" });
      expect(choices.look).toBe("light");
    }
  });

  it("round-trips, dropping unknown ids and putting picks back in story order under the limit", () => {
    const raw = JSON.stringify({
      layout: "grid",
      picks: { grid: ["library", "bogus", "months", "clock", "topAlbum", "decades"], chart: "nope" },
      shapes: { grid: "tall", liner: "round" },
      look: "dark",
    });
    const choices = parseExportChoices(raw);
    expect(choices.layout).toBe("grid");
    expect(choices.picks.grid).toEqual(["months", "clock", "decades", "topAlbum"]);
    expect(choices.picks.chart).toBeNull();
    expect(choices.shapes).toEqual({ liner: "tall", chart: "tall", grid: "tall" });
    expect(choices.look).toBe("dark");
    expect(parseExportChoices(serializeExportChoices(choices))).toEqual(choices);
  });

  it("makes Grid square and the others tall by default", () => {
    expect(defaultShape("grid")).toBe("square");
    expect(defaultShape("liner")).toBe("tall");
    expect(defaultShape("chart")).toBe("tall");
  });
});

describe("availableItems", () => {
  it("offers every item for a full year", () => {
    const full = review({ decades: [{ decade: 1990, plays: 600 }, { decade: 2000, plays: 300 }] });
    expect([...availableItems(full)].sort()).toEqual([...EXPORT_ITEMS].sort());
  });

  it("offers nothing for a year with no plays", () => {
    expect(availableItems(noPlays()).size).toBe(0);
  });

  it("leaves out what a thin year has too little of", () => {
    const thin = review({
      plays: 12,
      months: Array.from({ length: 12 }, (_, i) => ({ plays: i === 11 ? 12 : 0, album_id: i === 11 ? 1 : null })),
      top_album: { album_id: 1, plays: 4, members: 3, members_played: 2, min_member_plays: 0 },
      on_repeat: null,
      longest_night: null,
      marathon: null,
      hearts: 0,
      stars: [0, 0, 0, 0, 0],
      rediscovered: null,
      visualizers: [{ kind: "off", plays: 12, secs: 900 }],
      karaoke: null,
    });
    const items = availableItems(thin);
    for (const item of ["months", "clock", "decades", "topAlbum", "onRepeat", "longestNight", "marathon", "heartsStars", "visualizer", "karaoke"]) {
      expect(items.has(item as ExportItem)).toBe(false);
    }
    expect(items.has("library")).toBe(true);
    expect(items.has("firstAdded")).toBe(true);
  });

  it("needs most plays tagged and two buckets for the decades", () => {
    const two = [{ decade: 1990, plays: 300 }, { decade: 2000, plays: 100 }];
    expect(availableItems(review({ decades: [{ decade: 1990, plays: 900 }] })).has("decades")).toBe(false);
    expect(availableItems(review({ decades: two, untagged_plays: 500 })).has("decades")).toBe(false);
    expect(availableItems(review({ decades: two, untagged_plays: 10 })).has("decades")).toBe(true);
  });
});

describe("one rule with the story", () => {
  /** The story's told steps as image items. */
  const told = (r: Parameters<typeof storyKinds>[0]) =>
    storyKinds(r)
      .filter((kind) => kind !== "opening")
      .map((kind) => (kind === "hearts" ? "heartsStars" : kind));

  it("lists the story's steps past the opening, in the story's order", () => {
    expect([...EXPORT_ITEMS]).toEqual(STEP_ORDER.filter((k) => k !== "opening").map((k) => (k === "hearts" ? "heartsStars" : k)));
  });

  it("offers exactly the items whose step the story tells", () => {
    const years = [
      review({ decades: [{ decade: 1990, plays: 600 }, { decade: 2000, plays: 300 }] }),
      review(),
      review({ plays: 19, decades: [{ decade: 1990, plays: 10 }, { decade: 2000, plays: 5 }] }),
      review({ months: Array.from({ length: 12 }, (_, i) => ({ plays: i === 4 ? 30 : 0, album_id: 1 })) }),
      review({ hearts: 0, stars: [0, 0, 0, 0, 0], karaoke: { plays: 1, tracks: 1, secs: 60 } }),
      review({ albums_total: 0, albums_played: 0, first_added: null, rediscovered: null }),
      noPlays(),
    ];
    for (const year of years) {
      expect(EXPORT_ITEMS.filter((item) => availableItems(year).has(item))).toEqual(told(year));
    }
  });
});

describe("effectivePicks", () => {
  const fresh = parseExportChoices(undefined);

  it("starts each layout from its defaults", () => {
    expect(effectivePicks(fresh, "liner", all)).toEqual(["topAlbum", "onRepeat", "longestNight", "firstAdded", "rediscovered"]);
    expect(effectivePicks(fresh, "chart", all)).toEqual(["clock", "topAlbum", "onRepeat", "longestNight"]);
    expect(effectivePicks(fresh, "grid", all)).toEqual(["months", "topAlbum", "heartsStars", "library"]);
  });

  it("tops the defaults up in story order when some have no data", () => {
    const some = new Set<ExportItem>(["months", "clock", "decades", "topAlbum", "library"]);
    expect(effectivePicks(fresh, "grid", some)).toEqual(["months", "clock", "topAlbum", "library"]);
  });

  it("drops remembered picks the year has no data for", () => {
    const stored = { ...fresh, picks: { ...fresh.picks, liner: ["months", "karaoke", "library"] as ExportItem[] } };
    expect(effectivePicks(stored, "liner", new Set<ExportItem>(["months", "library"]))).toEqual(["months", "library"]);
  });

  it("keeps an emptied layout empty rather than refilling it", () => {
    const stored = { ...fresh, picks: { ...fresh.picks, chart: [] } };
    expect(effectivePicks(stored, "chart", all)).toEqual([]);
  });
});

describe("toggleItem and chipStates", () => {
  it("adds in story order and removes", () => {
    expect(toggleItem(["library"], "months", "grid", all)).toEqual(["months", "library"]);
    expect(toggleItem(["months", "library"], "months", "grid", all)).toEqual(["library"]);
  });

  it("refuses a pick past the layout's limit or with no data", () => {
    const full: ExportItem[] = ["months", "clock", "decades", "topAlbum"];
    expect(toggleItem(full, "library", "grid", all)).toEqual(full);
    expect(toggleItem(["months"], "karaoke", "grid", new Set<ExportItem>(["months"]))).toEqual(["months"]);
  });

  it("holds six for liner notes and four for the others", () => {
    expect(LAYOUT_LIMITS).toEqual({ liner: 6, chart: 4, grid: 4 });
    const five: ExportItem[] = ["months", "clock", "decades", "topAlbum", "onRepeat"];
    expect(toggleItem(five, "library", "liner", all)).toHaveLength(6);
  });

  it("blocks unpicked chips once the layout is full, and chips with no data always", () => {
    const full: ExportItem[] = ["months", "clock", "decades", "topAlbum"];
    const some = new Set<ExportItem>([...full, "library"]);
    const chips = chipStates(full, "grid", some);
    expect(chips.map((c) => c.item)).toEqual([...EXPORT_ITEMS]);
    expect(chips.find((c) => c.item === "months")).toEqual({ item: "months", on: true, blocked: null });
    expect(chips.find((c) => c.item === "library")?.blocked).toBe("full");
    expect(chips.find((c) => c.item === "karaoke")?.blocked).toBe("empty");
    const open = chipStates(["months"], "grid", some);
    expect(open.find((c) => c.item === "library")?.blocked).toBeNull();
    expect(open.find((c) => c.item === "karaoke")?.blocked).toBe("empty");
  });
});

describe("safeFileName", () => {
  it("names the image for the year in each locale", () => {
    expect(safeFileName(createT("en")((d) => d.year.export.fileName, { year: 2027 }))).toBe("My 2027 in Plisto.png");
    const fr = safeFileName(createT("fr")((d) => d.year.export.fileName, { year: 2027 }));
    expect(fr).toContain("2027");
    expect(fr.endsWith(".png")).toBe(true);
  });

  it("strips characters Windows refuses in a name", () => {
    expect(safeFileName('My: "2027"/<best>?')).toBe("My 2027best.png");
    expect(safeFileName("  ")).toBe("Plisto.png");
  });
});
