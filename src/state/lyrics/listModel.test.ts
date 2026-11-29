// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { chipCounts, isPreIndex, noLyricsCount, searchEntries, stepId, visibleEntries } from "./listModel";
import { searchTokens } from "../../lib/tokenMatch";
import { searchFold } from "../../lib/fold";

// -- Type Imports --
import type { LyricsEntry } from "./listModel";

function entry(id: number, title: string, artist: string, album: string, kind: LyricsEntry["kind"]): LyricsEntry {
  return { id, title, artist, album, fields: [title, artist, album].map(searchFold), kind, missing: false };
}

const LIBRARY: LyricsEntry[] = [
  entry(1, "Harbour Lights", "The Glass Orchard", "Salt Meridian", "plain"),
  entry(2, "Paper Lanterns", "The Glass Orchard", "Salt Meridian", "synced"),
  entry(3, "Quiet Engines", "The Glass Orchard", "Salt Meridian", "none"),
  entry(4, "Kitchen Tape 4", "Ines Calderon", "Kitchen Tapes", "plain"),
  entry(5, "Nuit blanche", "Camille Vautrin", "Les Heures creuses", "plain"),
];

const ids = (rows: readonly LyricsEntry[]) => rows.map((r) => r.id);

describe("searchEntries", () => {
  it("keeps everything for a blank search", () => {
    expect(ids(searchEntries(LIBRARY, searchTokens("  ")))).toEqual([1, 2, 3, 4, 5]);
  });

  it("needs every word somewhere in the title, artist or album, ignoring case and accents", () => {
    expect(ids(searchEntries(LIBRARY, searchTokens("glass SALT")))).toEqual([1, 2, 3]);
    expect(ids(searchEntries(LIBRARY, searchTokens("heures creuses")))).toEqual([5]);
    expect(ids(searchEntries(LIBRARY, searchTokens("accordion")))).toEqual([]);
  });
});

describe("chipCounts", () => {
  it("counts the whole library with no search", () => {
    expect(chipCounts(LIBRARY)).toEqual({ none: 1, plain: 3, synced: 1 });
  });

  it("follows the search: the counts describe the tracks the search left", () => {
    const searched = searchEntries(LIBRARY, searchTokens("orchard"));
    expect(chipCounts(searched)).toEqual({ none: 1, plain: 1, synced: 1 });
    expect(chipCounts(searchEntries(LIBRARY, searchTokens("kitchen")))).toEqual({ none: 0, plain: 1, synced: 0 });
  });

  it("skips a track the index has not examined", () => {
    expect(chipCounts([entry(9, "A", "B", "C", null)])).toEqual({ none: 0, plain: 0, synced: 0 });
  });
});

describe("isPreIndex", () => {
  it("holds while any track is not examined, not only when all are", () => {
    expect(isPreIndex(LIBRARY)).toBe(false);
    expect(isPreIndex([...LIBRARY, entry(9, "A", "B", "C", null)])).toBe(true);
  });
});

describe("visibleEntries", () => {
  it("shows every searched track with no chip", () => {
    expect(ids(visibleEntries(LIBRARY, null, null, false))).toEqual([1, 2, 3, 4, 5]);
  });

  it("filters the search by the chip", () => {
    const searched = searchEntries(LIBRARY, searchTokens("orchard"));
    expect(ids(visibleEntries(searched, "none", null, false))).toEqual([3]);
  });

  it("keeps a saved row held in place after it left the chip's kind", () => {
    // Track 1 was plain and is now synced: the Plain chip no longer matches it.
    const saved = LIBRARY.map((e) => (e.id === 1 ? { ...e, kind: "synced" as const } : e));
    expect(ids(visibleEntries(saved, "plain", null, false))).toEqual([4, 5]);
    expect(ids(visibleEntries(saved, "plain", 1, false))).toEqual([1, 4, 5]);
  });

  it("ignores the chip before the index", () => {
    expect(ids(visibleEntries(LIBRARY, "synced", null, true))).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("stepId", () => {
  const rows = LIBRARY.slice(0, 3);

  it("steps within the rows and stops at the ends", () => {
    expect(stepId(rows, 2, 1)).toBe(3);
    expect(stepId(rows, 3, 1)).toBe(3);
    expect(stepId(rows, 1, -1)).toBe(1);
  });

  it("starts from an end when the track is not in the rows", () => {
    expect(stepId(rows, 99, 1)).toBe(1);
    expect(stepId(rows, null, -1)).toBe(3);
  });

  it("has no step in an empty list", () => {
    expect(stepId([], 1, 1)).toBeNull();
  });
});

describe("noLyricsCount", () => {
  it("equals the No lyrics chip over the whole library", () => {
    expect(noLyricsCount(LIBRARY.map((e) => e.kind))).toBe(chipCounts(LIBRARY).none);
  });

  it("is null before the index has read every track, and for an empty library", () => {
    expect(noLyricsCount([...LIBRARY.map((e) => e.kind), null])).toBeNull();
    expect(noLyricsCount([])).toBeNull();
  });

  it("is a true zero when every track has lyrics", () => {
    expect(noLyricsCount(["plain", "synced"])).toBe(0);
  });
});
