// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  clearedKey,
  groupUnmatched,
  isBusyRefusal,
  lostItems,
  notesFact,
  pinnedFact,
  pointKind,
  ratingsFact,
  sheetPromptKey,
  shouldClearResult,
  unmatchedText,
} from "./restorePointModel";

// -- Type Imports --
import type { RestoreResult } from "../../../state/restorePoints/store";
import type { RestorePointRow, RestoreSummary, UnmatchedGroup } from "../../../types";

const ready = (reason: RestorePointRow["reason"], detail: string | null, version = "2.7.2"): RestorePointRow => ({
  file: "p.sqlite",
  reason,
  created_at: 1_700_000_000_000,
  bytes: 10,
  status: {
    kind: "ready",
    app_version: version,
    detail,
    albums: 1,
    singles: 2,
    playlists: 3,
    filed_tracks: 4,
    edited_tracks: 5,
    genre_tracks: 6,
  },
});

const summary = (over: Partial<RestoreSummary> = {}): RestoreSummary => ({
  albums: 10,
  singles: 4,
  playlists: 2,
  filed_tracks: 100,
  unmatched_tracks: 0,
  albums_not_recreated: 0,
  collapsed: 0,
  dropped_entries: 0,
  cleared_tracks: 0,
  rated_tracks: 0,
  pinned_boxes: 0,
  dissolved_pin_items: 0,
  dropped_pin_items: 0,
  noted_albums: 0,
  dropped_notes: 0,
  unmatched: [],
  ...over,
});

const group = (kind: UnmatchedGroup["kind"], title: string | null, paths: string[]): UnmatchedGroup => ({
  kind,
  id: title === null ? null : 1,
  title,
  paths,
});

describe("pointKind", () => {
  it("names a version point for the version that made it", () => {
    expect(pointKind(ready("version", "2.7.1"))).toEqual({ reason: "version", version: "2.7.2" });
  });

  it("reads daily and restore points by their reason", () => {
    expect(pointKind(ready("daily", null))).toEqual({ reason: "daily" });
    expect(pointKind(ready("restore", "old.sqlite"))).toEqual({ reason: "restore" });
  });

  it.each([
    "tags_apply",
    "merge_duplicates",
    "merge_albums",
    "delete_albums",
    "remove_root",
    "purge",
    "relocate",
    "stamp",
    "stamp_undo",
    "trim_replace",
    "merge_genres",
    "remove_genres",
  ])(
    "keeps the %s action",
    (key) => {
      expect(pointKind(ready("action", key))).toEqual({ reason: "action", action: key });
    },
  );

  it("keeps an unknown action as no action, never a raw key", () => {
    expect(pointKind(ready("action", "something_new"))).toEqual({ reason: "action", action: null });
    expect(pointKind(ready("action", null))).toEqual({ reason: "action", action: null });
  });
});

describe("ratingsFact", () => {
  it("keeps ratings for a point taken before them, and counts those a later point brings back", () => {
    expect(ratingsFact(summary({ rated_tracks: null }))).toEqual({ kind: "kept" });
    expect(ratingsFact(summary({ rated_tracks: 7 }))).toEqual({ kind: "back", n: 7 });
    expect(ratingsFact(summary({ rated_tracks: 0 }))).toBeNull();
  });
});

describe("pinnedFact", () => {
  it("keeps pinned boxes for a point taken before them, and counts those a later point brings back", () => {
    expect(pinnedFact(summary({ pinned_boxes: null }))).toEqual({ kind: "kept", changed: false });
    expect(pinnedFact(summary({ pinned_boxes: null, dissolved_pin_items: 1 }))).toEqual({ kind: "kept", changed: true });
    expect(pinnedFact(summary({ pinned_boxes: null, dropped_pin_items: 2 }))).toEqual({ kind: "kept", changed: true });
    expect(pinnedFact(summary({ pinned_boxes: 3 }))).toEqual({ kind: "back", n: 3 });
    expect(pinnedFact(summary({ pinned_boxes: 0 }))).toEqual({ kind: "back", n: 0 });
  });
});

describe("notesFact", () => {
  it("keeps notes for a point taken before them, and counts those a later point brings back", () => {
    expect(notesFact(summary({ noted_albums: null }))).toEqual({ kind: "kept", changed: false });
    expect(notesFact(summary({ noted_albums: 4 }))).toEqual({ kind: "back", n: 4 });
    expect(notesFact(summary({ noted_albums: 0 }))).toBeNull();
  });

  it("says an older point still drops the notes of albums it does not hold", () => {
    expect(notesFact(summary({ noted_albums: null, dropped_notes: 2 }))).toEqual({ kind: "kept", changed: true });
  });
});

describe("sheetPromptKey", () => {
  it("leaves ratings out of the prompt for a point taken before them", () => {
    expect(sheetPromptKey(summary({ rated_tracks: null }))).toBe("sheetPromptBeforeRatings");
    expect(sheetPromptKey(summary({ rated_tracks: 0 }))).toBe("sheetPrompt");
    expect(sheetPromptKey(summary({ rated_tracks: 5 }))).toBe("sheetPrompt");
  });
});

describe("clearedKey", () => {
  it("leaves ratings out of the cleared line for a point taken before them", () => {
    expect(clearedKey(summary({ rated_tracks: null }))).toBe("clearedBeforeRatings");
    expect(clearedKey(summary({ rated_tracks: 0 }))).toBe("cleared");
  });
});

describe("lostItems", () => {
  it("reports nothing lost for a clean restore", () => {
    expect(lostItems(summary())).toEqual({
      notFound: 0,
      notRecreated: 0,
      cleared: 0,
      pinDissolved: 0,
      pinDropped: 0,
      notesDropped: 0,
      allUnmatched: false,
    });
  });

  it("carries each loss on its own", () => {
    const lost = lostItems(
      summary({
        unmatched_tracks: 12,
        albums_not_recreated: 3,
        cleared_tracks: 9,
        dissolved_pin_items: 2,
        dropped_pin_items: 1,
        dropped_notes: 4,
      }),
    );
    expect(lost).toEqual({
      notFound: 12,
      notRecreated: 3,
      cleared: 9,
      pinDissolved: 2,
      pinDropped: 1,
      notesDropped: 4,
      allUnmatched: false,
    });
  });

  it("flags a point none of whose tracks were found", () => {
    expect(lostItems(summary({ filed_tracks: 0, unmatched_tracks: 40 })).allUnmatched).toBe(true);
  });

  it("does not call an empty point all unmatched", () => {
    expect(lostItems(summary({ filed_tracks: 0, unmatched_tracks: 0 })).allUnmatched).toBe(false);
  });
});

describe("result dismissal", () => {
  const busy: RestoreResult = { kind: "refused", file: "a", failure: { key: "busy", detail: null } };
  const failed: RestoreResult = { kind: "refused", file: "a", failure: { key: "failed", detail: "x" } };
  const done = (file: string): RestoreResult => ({ kind: "done", file, summary: summary(), beforePoint: null });

  it("recognises only a scan refusal as busy", () => {
    expect(isBusyRefusal(busy)).toBe(true);
    expect(isBusyRefusal(failed)).toBe(false);
    expect(isBusyRefusal(done("a"))).toBe(false);
    expect(isBusyRefusal(null)).toBe(false);
  });

  it("clears the result a sheet shows, and a scan refusal that replaced it", () => {
    const shown = done("a");
    expect(shouldClearResult(shown, shown)).toBe(true);
    expect(shouldClearResult(shown, busy)).toBe(true);
  });

  it("leaves a newer result, or none, alone", () => {
    const shown = done("a");
    expect(shouldClearResult(shown, done("b"))).toBe(false);
    expect(shouldClearResult(shown, failed)).toBe(false);
    expect(shouldClearResult(shown, null)).toBe(false);
  });
});

describe("groupUnmatched", () => {
  it("files singles under albums and keeps playlists and other apart", () => {
    const grouped = groupUnmatched([
      group("album", "A", ["a"]),
      group("single", "S", ["s"]),
      group("playlist", "P", ["p"]),
      group("other", null, ["o"]),
    ]);
    expect(grouped.albums.map((g) => g.title)).toEqual(["A", "S"]);
    expect(grouped.playlists.map((g) => g.title)).toEqual(["P"]);
    expect(grouped.other).toHaveLength(1);
  });
});

describe("unmatchedText", () => {
  const headings = { albums: "Albums", playlists: "Playlists", other: "Other tracks" };

  it("lists a heading per kind, a title per container and its paths indented", () => {
    const text = unmatchedText(
      [group("album", "Mezzanine", ["D:\\m\\1.flac", "D:\\m\\2.flac"]), group("playlist", "Drive", ["D:\\x.flac"])],
      headings,
    );
    expect(text).toBe("Albums\nMezzanine\n  D:\\m\\1.flac\n  D:\\m\\2.flac\n\nPlaylists\nDrive\n  D:\\x.flac");
  });

  it("lists the paths of tracks in no container flat under their heading", () => {
    expect(unmatchedText([group("other", null, ["D:\\o.flac"])], headings)).toBe("Other tracks\nD:\\o.flac");
  });

  it("is empty when nothing is unmatched", () => {
    expect(unmatchedText([], headings)).toBe("");
  });
});
