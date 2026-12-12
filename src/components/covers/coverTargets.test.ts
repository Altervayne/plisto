// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  albumPickerTarget,
  coverTargetOf,
  folderPickerTarget,
  trackCoverItem,
  tracksPickerTarget,
  trackPickerTarget,
} from "./coverTargets";

const album = { id: 7, kind: "album" as const, title: "Low Tide Radio", album_artist: "Ines Varga" };

describe("albumPickerTarget", () => {
  it("names an album and a single by their kind", () => {
    expect(albumPickerTarget(album, "Untitled").kind).toBe("album");
    expect(albumPickerTarget({ ...album, kind: "single" }, "Untitled").kind).toBe("single");
  });

  it("falls back to the untitled word and an empty artist", () => {
    const target = albumPickerTarget({ ...album, title: null, album_artist: null }, "Untitled");
    expect(target.title).toBe("Untitled");
    expect(target.subtitle).toBe("");
  });
});

describe("coverTargetOf", () => {
  it("binds a single through its album row", () => {
    expect(coverTargetOf(albumPickerTarget({ ...album, kind: "single" }, "Untitled"))).toEqual({
      kind: "album",
      id: 7,
    });
  });

  it("binds one track and a selection as a set of tracks", () => {
    expect(coverTargetOf(trackPickerTarget(4, "Soie", ""))).toEqual({ kind: "tracks", ids: [4] });
    const many = tracksPickerTarget([4, 5, 9]);
    expect(many.count).toBe(3);
    expect(coverTargetOf(many)).toEqual({ kind: "tracks", ids: [4, 5, 9] });
  });

  it("keeps a folder's path", () => {
    expect(coverTargetOf(folderPickerTarget("d:/music/a", "a", "9 tracks"))).toEqual({
      kind: "folder",
      path: "d:/music/a",
    });
  });
});

describe("trackCoverItem", () => {
  it("targets the album of a member and words it as the album's", () => {
    const item = trackCoverItem(4, "Soie", "Clemence", album, "Untitled");
    expect(item.ofAlbum).toBe(true);
    expect(item.target).toMatchObject({ kind: "album", id: 7 });
  });

  it("targets a single itself and a loose track by its own id", () => {
    const single = trackCoverItem(4, "Soie", "Clemence", { ...album, kind: "single" }, "Untitled");
    expect(single).toMatchObject({ ofAlbum: false, target: { kind: "single", id: 7 } });
    const loose = trackCoverItem(4, "Soie", "Clemence", undefined, "Untitled");
    expect(loose).toMatchObject({ ofAlbum: false, target: { kind: "track", id: 4, title: "Soie" } });
  });
});
