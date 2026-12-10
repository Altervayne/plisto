// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { playFromSource } from "./playFrom";

describe("playFromSource", () => {
  it("keeps the id of an album, a single and a playlist", () => {
    expect(playFromSource({ kind: "album", id: 3, label: "A" })).toEqual({ kind: "album", id: 3 });
    expect(playFromSource({ kind: "single", id: 4, label: "S" })).toEqual({ kind: "single", id: 4 });
    expect(playFromSource({ kind: "playlist", id: 5, label: "P" })).toEqual({ kind: "playlist", id: 5 });
  });

  it("reads History as history and every plain track list as tracks", () => {
    expect(playFromSource({ kind: "history" })).toEqual({ kind: "history" });
    for (const kind of ["files", "tracks", "singles", "unsorted"] as const) {
      expect(playFromSource({ kind })).toEqual({ kind: "tracks" });
    }
  });
});
