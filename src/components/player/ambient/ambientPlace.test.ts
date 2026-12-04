// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { ambientFrameKey, ambientPlace, heldWhileLoading, rowLifted } from "./ambientPlace";

// -- Type Imports --
import type { AmbientLayoutFacts } from "./ambientPlace";

const facts = (over: Partial<AmbientLayoutFacts>): AmbientLayoutFacts => ({
  place: "center",
  karaoke: false,
  lyricBox: false,
  sheetOpen: false,
  ...over,
});

describe("ambientPlace", () => {
  it("follows the stored position without karaoke", () => {
    expect(ambientPlace("centered", false)).toBe("center");
    expect(ambientPlace("corner", false)).toBe("corner");
  });

  it("takes the corner whenever karaoke is on", () => {
    expect(ambientPlace("centered", true)).toBe("corner");
    expect(ambientPlace("corner", true)).toBe("corner");
  });
});

describe("rowLifted", () => {
  it("lifts the centered row only while the lyric box shows", () => {
    expect(rowLifted("center", true)).toBe(true);
    expect(rowLifted("center", false)).toBe(false);
    expect(rowLifted("corner", true)).toBe(false);
  });
});

describe("ambientFrameKey", () => {
  it("reports the lifted row apart from the unlifted one", () => {
    expect(ambientFrameKey(facts({ lyricBox: true }))).not.toBe(ambientFrameKey(facts({ lyricBox: false })));
  });

  it("changes with the place, karaoke and the sheet", () => {
    const base = ambientFrameKey(facts({}));
    expect(ambientFrameKey(facts({ place: "corner" }))).not.toBe(base);
    expect(ambientFrameKey(facts({ sheetOpen: true }))).not.toBe(base);
    const corner = ambientFrameKey(facts({ place: "corner" }));
    expect(ambientFrameKey(facts({ place: "corner", karaoke: true }))).not.toBe(corner);
  });

  it("holds when the lyric box shows beside the corner tile, which it never moves", () => {
    expect(ambientFrameKey(facts({ place: "corner", lyricBox: true }))).toBe(ambientFrameKey(facts({ place: "corner" })));
  });

  it("is stable for equal facts", () => {
    expect(ambientFrameKey(facts({ lyricBox: true, sheetOpen: true }))).toBe(
      ambientFrameKey(facts({ lyricBox: true, sheetOpen: true })),
    );
  });
});

describe("heldWhileLoading", () => {
  it("keeps the last settled value while the lyrics load", () => {
    expect(heldWhileLoading(true, false, true)).toBe(true);
    expect(heldWhileLoading(true, true, false)).toBe(false);
  });

  it("reads false while the first track loads, with nothing settled", () => {
    expect(heldWhileLoading(true, true, null)).toBe(false);
  });

  it("releases to the loaded value, none included", () => {
    expect(heldWhileLoading(false, false, true)).toBe(false);
    expect(heldWhileLoading(false, true, null)).toBe(true);
  });
});
