// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { playingRatable, ratableReason } from "./useRatable";

const present = { id: 7, missing_at: null };

describe("ratableReason", () => {
  it("names nothing playing first", () => {
    expect(ratableReason(null, null, undefined)).toBe("nothing");
    expect(ratableReason(null, {}, present)).toBe("nothing");
  });

  it("puts a seated plugin stream outside the library", () => {
    expect(ratableReason(7, { plugin_id: "radio" }, present)).toBe("notInLibrary");
  });

  it("puts an opened file (negative id) outside the library", () => {
    expect(ratableReason(-41, null, undefined)).toBe("notInLibrary");
    expect(ratableReason(-41, null, { id: -41, missing_at: null })).toBe("notInLibrary");
  });

  it("treats a track the library has not loaded as outside it", () => {
    expect(ratableReason(7, null, null)).toBe("notInLibrary");
  });

  it("reports a missing file as gone", () => {
    expect(ratableReason(7, null, { id: 7, missing_at: 1700000000 })).toBe("gone");
  });

  it("is ratable for a present library track", () => {
    expect(ratableReason(7, null, present)).toBeNull();
  });
});

describe("playingRatable", () => {
  it("is true for a present library track with the player on", () => {
    expect(playingRatable(true, 7, null, present)).toBe(true);
  });

  it("is false for an opened file, a plugin stream, a gone track, nothing playing and a player that is off", () => {
    expect(playingRatable(true, -41, null, { id: -41, missing_at: null })).toBe(false);
    expect(playingRatable(true, 7, { plugin_id: "radio" }, present)).toBe(false);
    expect(playingRatable(true, 7, null, { id: 7, missing_at: 1 })).toBe(false);
    expect(playingRatable(true, null, null, null)).toBe(false);
    expect(playingRatable(false, 7, null, present)).toBe(false);
  });
});
