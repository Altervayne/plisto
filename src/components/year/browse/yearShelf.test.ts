// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { YEAR_BROWSE_BYS, yearNote, yearShelf } from "./yearShelf";
import { browseOrder } from "../../collection/browse/browseOrder";
import { createT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow, YearReview } from "../../../types";

const en = createT("en");
const NOW = Date.UTC(2027, 11, 10) / 1000;

function album(id: number, title: string): AlbumRow {
  return {
    id,
    title,
    album_artist: "A",
    year: 2000,
    genre: null,
    cover_id: null,
    kind: "album",
    track_count: 1,
    created_at: NOW,
    updated_at: NOW,
  };
}

const review = {
  albums: [
    { album_id: 10, plays: 142, peak_month: 3, peak_month_plays: 118 },
    { album_id: 11, plays: 6, peak_month: 1, peak_month_plays: 6 },
    { album_id: 12, plays: 1, peak_month: 3, peak_month_plays: 1 },
    { album_id: 13, plays: 0, peak_month: 1, peak_month_plays: 0 },
  ],
} as YearReview;

describe("yearShelf", () => {
  const shelf = yearShelf(review);

  it("holds the records played in the year", () => {
    expect([...shelf.filter].sort()).toEqual([10, 11, 12]);
  });

  it("orders the year's shelf by busiest month and leaves the rest of the library out", () => {
    const order = browseOrder({
      albums: [album(9, "Unplayed"), album(10, "Ultramarine"), album(11, "Hotel"), album(12, "Kilowatt")],
      membership: [],
      genres: [],
      by: "month",
      kinds: { albums: true, singles: true },
      now: NOW,
      filter: shelf.filter,
      peaks: shelf.peaks,
    });
    expect(order.items.map((a) => a.id)).toEqual([11, 10, 12]);
    expect(order.rail.map((r) => r.key)).toEqual(["1", "3"]);
  });

  it("offers Month first, then the Collection groupings", () => {
    expect(YEAR_BROWSE_BYS).toEqual(["month", "none", "artist", "genre", "year", "recent"]);
  });
});

describe("yearNote", () => {
  const shelf = yearShelf(review);

  it("says the year's plays and how many fell in the busiest month", () => {
    expect(yearNote(shelf, 10, en)).toBe("142 plays this year, 118 of them in March");
  });

  it("says all when every play fell in one month", () => {
    expect(yearNote(shelf, 11, en)).toBe("6 plays this year, all in January");
  });

  it("reads a single play plainly", () => {
    expect(yearNote(shelf, 12, en)).toBe("1 play this year, in March");
  });

  it("has nothing to say about a record the year did not play", () => {
    expect(yearNote(shelf, 13, en)).toBeNull();
  });
});
