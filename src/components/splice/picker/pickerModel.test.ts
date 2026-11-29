// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  LONG_SECS,
  ROW_CAP,
  firstOpenable,
  libraryRows,
  pickerView,
  recentRows,
  stepOpenable,
} from "./pickerModel";

// -- Type Imports --
import type { AlbumRow, TrackRow } from "../../../types";

function track(id: number, over: Partial<TrackRow> = {}): TrackRow {
  return {
    id,
    source_path: `C:\\Music\\t${id}.flac`,
    filename: `t${id}.flac`,
    ext: "flac",
    duration_secs: 200,
    raw_title: `Title ${id}`,
    raw_artist: null,
    raw_album: null,
    missing_at: null,
    title_edit: null,
    artist_edit: null,
    album_edit: null,
    ...over,
  } as TrackRow;
}

const NO_ALBUMS = new Map<number, AlbumRow>();
const present = () => true;
const view = (tracks: TrackRow[], query = "", long = false) =>
  pickerView({ rows: libraryRows(tracks, NO_ALBUMS), recents: [], query, long });
const keys = (v: { rows: { key: string }[] }) => v.rows.map((r) => r.key);

describe("search", () => {
  const tracks = [
    track(1, { raw_title: "Caf\u00e9 del Mar", raw_artist: "Orchard", raw_album: "Salt" }),
    track(2, { raw_title: "Other", raw_artist: "Nobody", filename: "orchard-live.flac" }),
    track(3, { raw_title: "Nope" }),
  ];

  it("matches accent-blind on title, artist, album and filename", () => {
    expect(keys(view(tracks, "cafe"))).toEqual(["track:1"]);
    expect(keys(view(tracks, "salt"))).toEqual(["track:1"]);
    expect(keys(view(tracks, "orchard")).sort()).toEqual(["track:1", "track:2"]);
  });

  it("requires every token to hit", () => {
    expect(keys(view(tracks, "orchard salt"))).toEqual(["track:1"]);
    expect(view(tracks, "orchard zzz").rows).toEqual([]);
  });

  it("orders by score, then title", () => {
    const list = [
      track(1, { raw_title: "Zeta", raw_artist: "Moon" }),
      track(2, { raw_title: "Moon Song" }),
      track(3, { raw_title: "Beta Moon" }),
      track(4, { raw_title: "Alpha Moon" }),
    ];
    // A title start outranks a word-start hit, which outranks an artist-field hit; ties sort by title.
    expect(keys(view(list, "moon"))).toEqual(["track:2", "track:4", "track:3", "track:1"]);
  });

  it("labels the view matches with the full count past the cap", () => {
    const many = Array.from({ length: ROW_CAP + 7 }, (_, i) => track(i + 1, { raw_title: `Hit ${i}` }));
    const v = view(many, "hit");
    expect(v.label).toBe("matches");
    expect(v.rows).toHaveLength(ROW_CAP);
    expect(v.count).toBe(ROW_CAP + 7);
  });

  it("reaches gone and unsupported library rows, dimmed", () => {
    const v = view(
      [track(1, { raw_title: "Same", missing_at: 5 }), track(2, { raw_title: "Same", ext: "wma" })],
      "same",
    );
    expect(v.rows.map((r) => r.state).sort()).toEqual(["gone", "unsupported"]);
  });
});

describe("the Over 15 min chip", () => {
  const tracks = [
    track(1, { duration_secs: LONG_SECS }),
    track(2, { duration_secs: LONG_SECS - 1 }),
    track(3, { duration_secs: 4000 }),
    track(4, { duration_secs: null }),
    track(5, { duration_secs: 2000, raw_title: "Match five" }),
  ];

  it("lists files at or over the threshold, longest first, with the full count", () => {
    const v = view(tracks, "", true);
    expect(v.label).toBe("longest");
    expect(keys(v)).toEqual(["track:3", "track:5", "track:1"]);
    expect(v.count).toBe(3);
    expect(v.target).toBe(0);
  });

  it("narrows a query instead of sorting by length", () => {
    const v = view(tracks, "title", true);
    expect(v.label).toBe("matches");
    expect(keys(v).sort()).toEqual(["track:1", "track:3"]);
    expect(keys(view(tracks, "match", true))).toEqual(["track:5"]);
  });
});

describe("recent view", () => {
  it("lists the recents capped at five and targets nothing", () => {
    const rows = libraryRows(Array.from({ length: 8 }, (_, i) => track(i + 1)), NO_ALBUMS);
    const v = pickerView({ rows, recents: rows, query: "  ", long: false });
    expect(v.label).toBe("recent");
    expect(v.rows).toHaveLength(5);
    expect(v.count).toBe(5);
    expect(v.target).toBe(-1);
  });

  it("targets the first openable match once a query is typed", () => {
    const v = view(
      [track(1, { raw_title: "Same", missing_at: 1 }), track(2, { raw_title: "Same" })],
      "same",
    );
    expect(v.rows[v.target].key).toBe("track:2");
  });
});

describe("recentRows", () => {
  const file = { kind: "file" as const, path: "D:\\Rips\\Show.mp3", name: "Show", ext: "mp3", secs: 3000 };

  it("builds an outside row with its folder", () => {
    const [row] = recentRows([{ kind: "file", ref: file }], NO_ALBUMS, present);
    expect(row).toMatchObject({ outside: true, folder: "D:\\Rips", meta: "D:\\Rips", state: "ok", format: "MP3" });
  });

  it("dims an outside row whose folder is absent", () => {
    const [row] = recentRows([{ kind: "file", ref: file }], NO_ALBUMS, () => false);
    expect(row.state).toBe("gone");
  });

  it("dims an outside row the cutter refuses", () => {
    const [row] = recentRows([{ kind: "file", ref: { ...file, ext: "wma" } }], NO_ALBUMS, present);
    expect(row.state).toBe("unsupported");
  });
});

describe("stepping over dimmed rows", () => {
  const rows = libraryRows(
    [track(1), track(2, { missing_at: 1 }), track(3, { ext: "wma" }), track(4), track(5, { missing_at: 1 })],
    NO_ALBUMS,
  );

  it("finds the first openable row", () => {
    expect(firstOpenable(rows)).toBe(0);
    expect(firstOpenable(rows.slice(1, 3))).toBe(-1);
  });

  it("skips dimmed rows in both directions", () => {
    expect(stepOpenable(rows, -1, 1)).toBe(0);
    expect(stepOpenable(rows, 0, 1)).toBe(3);
    expect(stepOpenable(rows, 3, -1)).toBe(0);
  });

  it("stays put at either end", () => {
    expect(stepOpenable(rows, 3, 1)).toBe(3);
    expect(stepOpenable(rows, 0, -1)).toBe(0);
    expect(stepOpenable(rows, -1, -1)).toBe(-1);
  });
});
