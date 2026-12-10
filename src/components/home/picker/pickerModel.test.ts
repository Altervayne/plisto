// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { firstFree, pickerGroups, pickerRow, pickerRows, returnFocus, stepRow } from "./pickerModel";
import { BOX_LABEL } from "../boxLabels";
import { en } from "../../../i18n/en";

// -- Type Imports --
import type { BoxSeed, BoxType } from "../boxCatalog";

const name = (type: BoxType) => BOX_LABEL[type](en);
// A mid-June date with Year in Plisto on: the seasonal year box is not offered.
const JUNE = { now: new Date(2026, 5, 15), yearOn: true };
const DECEMBER = { now: new Date(2026, 11, 15), yearOn: true };
const placed = (...types: BoxType[]): BoxSeed[] => types.map((type) => ({ id: type, type, size: "2x1" }));
const typesOf = (mode: "player" | "organizer" | "both", layout: BoxSeed[] = [], query = "", offer = JUNE) =>
  pickerRows(pickerGroups(mode, layout, name, query, offer)).map((row) => row.type);

describe("pickerGroups", () => {
  it("lists Player's sections in the picker order, with Favourites under Library", () => {
    const groups = pickerGroups("player", [], name, "", JUNE);
    expect(groups.map((group) => group.section)).toEqual(["listening", "library", "yours"]);
    expect(typesOf("player")).toEqual([
      "playNext",
      "recentlyPlayed",
      "mostPlayed",
      "rediscover",
      "onThisDay",
      "spin",
      "moreFromArtist",
      "recentlyAdded",
      "favourites",
      "pinned",
      "spotlight",
    ]);
  });

  it("leads Organizer with its own section, Lyrics missing first, and offers Favourites without Listening", () => {
    const groups = pickerGroups("organizer", [], name, "", JUNE);
    expect(groups.map((group) => group.section)).toEqual(["organizer", "library", "yours"]);
    expect(typesOf("organizer")).toEqual([
      "lyricsMissing",
      "missingCovers",
      "unsortedStat",
      "unsortedPreview",
      "missingMetadata",
      "recentlyAdded",
      "favourites",
      "pinned",
      "spotlight",
    ]);
  });

  it("shows every section with a box in Both, Organizer last", () => {
    const groups = pickerGroups("both", [], name, "", JUNE);
    expect(groups.map((group) => group.section)).toEqual(["listening", "library", "yours", "organizer"]);
    expect(typesOf("both")).toHaveLength(16);
  });

  it("filters on the name, ignoring case and accents, and drops emptied sections", () => {
    expect(typesOf("player", [], "PLAY")).toEqual(["playNext", "recentlyPlayed", "mostPlayed"]);
    expect(pickerGroups("player", [], name, "play", JUNE).map((group) => group.section)).toEqual(["listening"]);
    expect(typesOf("player", [], "favourités")).toEqual(["favourites"]);
  });

  it("lists nothing when no name matches", () => {
    expect(pickerGroups("both", [], name, "charts", JUNE)).toEqual([]);
  });
});

describe("the year box offer", () => {
  it("is listed first in Listening from 1 December to 31 January, with the look-back on", () => {
    expect(typesOf("player", [], "", DECEMBER)[0]).toBe("yearReview");
    for (const now of [new Date(2026, 11, 1), new Date(2027, 0, 31)]) {
      expect(typesOf("player", [], "", { now, yearOn: true })).toContain("yearReview");
    }
  });

  it("is not listed on 30 November or 1 February", () => {
    for (const now of [new Date(2026, 10, 30), new Date(2027, 1, 1), new Date(2026, 5, 15)]) {
      expect(typesOf("player", [], "", { now, yearOn: true })).not.toContain("yearReview");
    }
  });

  it("is never listed while Year in Plisto is off", () => {
    expect(typesOf("player", [], "", { now: new Date(2026, 11, 24), yearOn: false })).not.toContain("yearReview");
    expect(typesOf("both", [], "", { now: new Date(2026, 11, 24), yearOn: false })).not.toContain("yearReview");
  });

  it("is a Player and Both box, never Organizer", () => {
    expect(typesOf("organizer", [], "", DECEMBER)).not.toContain("yearReview");
    expect(typesOf("both", [], "", DECEMBER)).toContain("yearReview");
  });

  it("leaves On this day unaffected by the switch and the season", () => {
    expect(typesOf("player", [], "", { now: new Date(2026, 5, 15), yearOn: false })).toContain("onThisDay");
  });

  it("marks a placed year box On Home", () => {
    expect(pickerRow("yearReview", placed("yearReview")).onHome).toBe(true);
  });
});

describe("pickerRow", () => {
  it("reads a placed single box as On Home and an unplaced one as free", () => {
    expect(pickerRow("recentlyPlayed", placed("recentlyPlayed"))).toEqual({
      type: "recentlyPlayed",
      many: false,
      count: 1,
      onHome: true,
    });
    expect(pickerRow("mostPlayed", placed("recentlyPlayed")).onHome).toBe(false);
  });
});

describe("firstFree", () => {
  it("opens on the first box that can still be added", () => {
    const rows = pickerRows(pickerGroups("player", placed("playNext", "recentlyPlayed"), name, "", JUNE));
    expect(firstFree(rows)).toBe("mostPlayed");
  });

  it("falls back to the first row when every box is placed, and to none when nothing is listed", () => {
    const all = placed(
      "playNext",
      "recentlyPlayed",
      "mostPlayed",
      "rediscover",
      "spin",
      "moreFromArtist",
      "recentlyAdded",
      "favourites",
      "onThisDay",
    );
    // Pinned is never On Home, so it stays the one box that can still be added.
    expect(firstFree(pickerRows(pickerGroups("player", all, name, "", JUNE)))).toBe("pinned");
    expect(firstFree(pickerRows(pickerGroups("player", all, name, "favour", JUNE)))).toBe("favourites");
    expect(firstFree([])).toBeNull();
  });
});

describe("stepRow", () => {
  const rows = pickerRows(pickerGroups("player", [], name, "", JUNE));

  it("moves down and up a row", () => {
    expect(stepRow(rows, "recentlyPlayed", 1)).toBe("mostPlayed");
    expect(stepRow(rows, "recentlyPlayed", -1)).toBe("playNext");
  });

  it("wraps at both ends, across sections", () => {
    expect(stepRow(rows, "spotlight", 1)).toBe("playNext");
    expect(stepRow(rows, "playNext", -1)).toBe("spotlight");
    expect(stepRow(rows, "moreFromArtist", 1)).toBe("recentlyAdded");
  });

  it("enters the list at the top from the filter, and goes nowhere in an empty list", () => {
    expect(stepRow(rows, null, 1)).toBe("playNext");
    expect(stepRow([], null, 1)).toBeNull();
  });
});

describe("returnFocus", () => {
  it("puts focus back on the opener while it is in the document", () => {
    const opener = { isConnected: true, focus: vi.fn() };
    expect(returnFocus(opener)).toBe(true);
    expect(opener.focus).toHaveBeenCalledOnce();
  });

  it("leaves focus alone when the opener is gone", () => {
    const opener = { isConnected: false, focus: vi.fn() };
    expect(returnFocus(opener)).toBe(false);
    expect(returnFocus(null)).toBe(false);
    expect(opener.focus).not.toHaveBeenCalled();
  });
});
