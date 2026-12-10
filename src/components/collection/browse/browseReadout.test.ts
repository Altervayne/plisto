// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { browseOrder } from "./browseOrder";
import { browseReadout } from "./browseReadout";
import { createT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow } from "../../../types";

const NOW = Date.UTC(2026, 10, 6) / 1000;
const en = createT("en");

function album(id: number, title: string, year: number | null): AlbumRow {
  return {
    id,
    title,
    album_artist: "A",
    year,
    genre: null,
    cover_id: null,
    kind: "album",
    track_count: 1,
    created_at: NOW,
    updated_at: NOW,
  };
}

const ALBUMS = [album(1, "Alpha", 1994), album(2, "Bravo", 2003), album(3, "Charlie", 1999)];
const order = (by: "none" | "year") =>
  browseOrder({ albums: ALBUMS, membership: [], genres: [], by, kinds: { albums: true, singles: true }, now: NOW });

describe("browseReadout", () => {
  it("reads the place alone when ungrouped", () => {
    expect(browseReadout(order("none"), 1, 2026, en)).toBe("2 of 3");
  });

  it("leads with the focused record's group when grouped", () => {
    expect(browseReadout(order("year"), 0, 2026, en)).toBe("2000s - 1 of 3");
    expect(browseReadout(order("year"), 2, 2026, en)).toBe("1990s - 3 of 3");
  });

  it("is empty for an empty shelf", () => {
    const empty = browseOrder({ albums: [], membership: [], genres: [], by: "none", kinds: { albums: true, singles: true }, now: NOW });
    expect(browseReadout(empty, 0, 2026, en)).toBe("");
  });
});
