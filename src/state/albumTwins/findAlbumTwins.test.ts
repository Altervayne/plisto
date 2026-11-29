// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { findAlbumTwins } from "./findAlbumTwins";

// -- Type Imports --
import type { AlbumRow } from "../../types";

function album(id: number, title: string | null, artist: string | null, extra: Partial<AlbumRow> = {}): AlbumRow {
  return {
    id,
    title,
    album_artist: artist,
    year: null,
    genre: null,
    cover_id: null,
    kind: "album",
    track_count: 5,
    created_at: 1,
    updated_at: 1,
    ...extra,
  };
}

const keys = (r: { groups: { key: string }[] }) => r.groups.map((g) => g.key);

describe("findAlbumTwins", () => {
  it("groups albums that fold to one title and artist as a twin set", () => {
    const r = findAlbumTwins([album(1, "Discovery", "Daft Punk"), album(2, "Discovery", "Daft Punk")], []);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ key: "1,2", tier: "twin", reason: "same", albumIds: [1, 2] });
  });

  it("folds case, runs of spaces and NFC", () => {
    const r = findAlbumTwins(
      [album(1, "Café  Del Mar", "A"), album(2, "café del mar", " a "), album(3, "CAFÉ DEL MAR", "A")],
      [],
    );
    expect(keys(r)).toEqual(["1,2,3"]);
    expect(r.groups[0].tier).toBe("twin");
  });

  it("leaves singles and untitled albums out", () => {
    const r = findAlbumTwins(
      [
        album(1, "Song", "A", { kind: "single" }),
        album(2, "Song", "A", { kind: "single" }),
        album(3, null, "A"),
        album(4, "  ", "A"),
        album(5, "", "A"),
        album(6, "Song", "A"),
      ],
      [],
    );
    expect(r.groups).toEqual([]);
  });

  it("keeps three albums in one group, ids ascending", () => {
    const r = findAlbumTwins([album(9, "X", "A"), album(3, "X", "A"), album(5, "X", "A")], []);
    expect(r.groups[0].albumIds).toEqual([3, 5, 9]);
    expect(r.groups[0].key).toBe("3,5,9");
  });

  it("never groups different named artists", () => {
    const r = findAlbumTwins([album(1, "Greatest Hits", "Queen"), album(2, "Greatest Hits", "ABBA")], []);
    expect(r.groups).toEqual([]);
  });

  it("is possible, not twin, when two set years differ", () => {
    const r = findAlbumTwins(
      [album(1, "X", "A", { year: 1999 }), album(2, "X", "A", { year: 2004 }), album(3, "X", "A")],
      [],
    );
    expect(r.groups[0]).toMatchObject({ tier: "possible", reason: "yearsDiffer", years: [1999, 2004] });
  });

  it("stays a twin when only one side has a year", () => {
    const r = findAlbumTwins([album(1, "X", "A", { year: 1999 }), album(2, "X", "A")], []);
    expect(r.groups[0]).toMatchObject({ tier: "twin", reason: "same" });
  });

  it("joins blank artists to the only named artist as a possible group", () => {
    const r = findAlbumTwins([album(1, "X", "A"), album(2, "X", null), album(3, "X", " ")], []);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ key: "1,2,3", tier: "possible", reason: "oneNoArtist", artist: "A" });
  });

  it("pairs blanks together when several named artists exist", () => {
    const r = findAlbumTwins(
      [album(1, "X", "A"), album(2, "X", "B"), album(3, "X", null), album(4, "X", null)],
      [],
    );
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ key: "3,4", tier: "possible", reason: "noArtist", artist: null });
  });

  it("splits a title with two named sets and keeps a lone blank out", () => {
    const r = findAlbumTwins(
      [album(1, "X", "A"), album(2, "X", "A"), album(3, "X", "B"), album(4, "X", "B"), album(5, "X", null)],
      [],
    );
    expect(keys(r)).toEqual(["1,2", "3,4"]);
  });

  it("pairs blanks when no artist is named", () => {
    const r = findAlbumTwins([album(1, "X", null), album(2, "X", null)], []);
    expect(r.groups[0]).toMatchObject({ tier: "possible", reason: "noArtist" });
  });

  it("lists a group with every pair dismissed as dismissed", () => {
    const albums = [album(1, "X", "A"), album(2, "X", "A"), album(3, "X", "A")];
    const all = [
      { album_lo: 1, album_hi: 2 },
      { album_lo: 1, album_hi: 3 },
      { album_lo: 2, album_hi: 3 },
    ];
    const r = findAlbumTwins(albums, all);
    expect(r.groups).toEqual([]);
    expect(r.dismissed.map((g) => g.key)).toEqual(["1,2,3"]);
  });

  it("reopens a dismissed pair when a third album joins", () => {
    const pair = [{ album_lo: 1, album_hi: 2 }];
    expect(findAlbumTwins([album(1, "X", "A"), album(2, "X", "A")], pair).dismissed).toHaveLength(1);
    const r = findAlbumTwins([album(1, "X", "A"), album(2, "X", "A"), album(3, "X", "A")], pair);
    expect(keys(r)).toEqual(["1,2,3"]);
    expect(r.dismissed).toEqual([]);
  });

  it("orders by folded title, folded artist, then lowest id, whatever the input order", () => {
    const albums = [
      album(7, "Zed", "A"),
      album(8, "Zed", "A"),
      album(5, "alpha", "B"),
      album(6, "Alpha", "B"),
      album(3, "Alpha", "A"),
      album(4, "Alpha", "A"),
    ];
    const expected = ["3,4", "5,6", "7,8"];
    expect(keys(findAlbumTwins(albums, []))).toEqual(expected);
    expect(keys(findAlbumTwins([...albums].reverse(), []))).toEqual(expected);
  });
});
