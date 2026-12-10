// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { browseOrder } from "./browseOrder";

// -- Type Imports --
import type { BrowseBy, MonthPeak } from "./browseOrder";
import type { AlbumRow } from "../../../types";

const NOW = Date.UTC(2027, 11, 10) / 1000;
const BOTH = { albums: true, singles: true };

function album(id: number, title: string, kind: "album" | "single" = "album"): AlbumRow {
  return {
    id,
    title,
    album_artist: "A",
    year: 2000,
    genre: null,
    cover_id: null,
    kind,
    track_count: 1,
    created_at: NOW,
    updated_at: NOW,
  };
}

const ALBUMS = [album(1, "Alpha"), album(2, "Bravo"), album(3, "Charlie"), album(4, "Delta"), album(5, "Echo", "single")];

const PEAKS = new Map<number, MonthPeak>([
  [1, { month: 3, plays: 4 }],
  [2, { month: 1, plays: 2 }],
  [3, { month: 3, plays: 9 }],
  [5, { month: 11, plays: 1 }],
]);

function order(by: BrowseBy, filter?: ReadonlySet<number>, peaks?: ReadonlyMap<number, MonthPeak>) {
  return browseOrder({ albums: ALBUMS, membership: [], genres: [], by, kinds: BOTH, now: NOW, filter, peaks });
}

const ids = (o: { items: AlbumRow[] }) => o.items.map((a) => a.id);

describe("browseOrder filter", () => {
  it("shows only the albums in the filter, in the grouping's order", () => {
    expect(ids(order("none", new Set([4, 2, 1])))).toEqual([1, 2, 4]);
  });

  it("shows nothing for an empty filter", () => {
    expect(order("none", new Set()).items).toEqual([]);
  });

  it("keeps every album without a filter", () => {
    expect(ids(order("none"))).toEqual([1, 2, 3, 4, 5]);
  });

  it("answers no offset for a filtered-out album", () => {
    expect(order("none", new Set([1])).offsetOf(2)).toBeNull();
  });
});

describe("browseOrder month", () => {
  const year = order("month", new Set(PEAKS.keys()), PEAKS);

  it("orders by busiest month, the record played most in it first", () => {
    expect(ids(year)).toEqual([2, 3, 1, 5]);
  });

  it("labels one group per month", () => {
    expect(year.groups).toEqual([
      { label: { kind: "month", month: 1 }, start: 0 },
      { label: { kind: "month", month: 3 }, start: 1 },
      { label: { kind: "month", month: 11 }, start: 3 },
    ]);
  });

  it("keys the rail by month number, one entry per month played", () => {
    expect(year.letters).toBe(false);
    expect(year.railKey).toEqual(["1", "3", "3", "11"]);
    expect(year.rail.map((r) => [r.key, r.index])).toEqual([
      ["1", 0],
      ["3", 1],
      ["11", 3],
    ]);
  });

  it("puts a record with no month last, in its own group", () => {
    const o = order("month", new Set([1, 4]), PEAKS);
    expect(ids(o)).toEqual([1, 4]);
    expect(o.groups[1]).toEqual({ label: { kind: "noMonth" }, start: 1 });
  });
});
