// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { changes, hasOwnArt, keptBehind, libraryNext, ownArtNext, slotsOf } from "./coverBinding";

// -- Type Imports --
import type { CoverState } from "../../types";

const none = { coverId: null, keptArtId: null, library: false };

function state(over: Partial<CoverState> = {}): CoverState {
  return { cover_id: null, source: null, library_id: null, kept_art_id: null, kept_art: null, own_art: false, ...over };
}

describe("slotsOf", () => {
  it("reads any target but a set of tracks as one slot", () => {
    const target = { kind: "album" as const, id: 3 };
    expect(slotsOf(target, [{ coverId: 9, keptArtId: null, library: false }])).toEqual([
      { target, coverId: 9, keptArtId: null, library: false },
    ]);
  });

  it("groups the tracks of a set bound alike, in order", () => {
    const slots = slotsOf({ kind: "tracks", ids: [1, 2, 3, 4] }, [
      { coverId: 5, keptArtId: 6, library: true },
      none,
      { coverId: 5, keptArtId: 6, library: true },
      { coverId: 5, keptArtId: null, library: true },
    ]);
    expect(slots.map((s) => [s.target, s.coverId, s.keptArtId])).toEqual([
      [{ kind: "tracks", ids: [1, 3] }, 5, 6],
      [{ kind: "tracks", ids: [2] }, null, null],
      [{ kind: "tracks", ids: [4] }, 5, null],
    ]);
  });
});

describe("keptBehind and libraryNext", () => {
  it("keeps the user's bound image, or the one a Plisto cover already keeps, and never a Plisto cover", () => {
    expect(keptBehind({ coverId: 4, keptArtId: null, library: false })).toBe(4);
    expect(keptBehind({ coverId: 5, keptArtId: 4, library: true })).toBe(4);
    expect(keptBehind({ coverId: 5, keptArtId: null, library: true })).toBeNull();
    expect(keptBehind(none)).toBeNull();
  });

  it("binds the cover over every slot", () => {
    const target = { kind: "folder" as const, path: "c:\\music\\a" };
    expect(libraryNext(slotsOf(target, [{ coverId: 4, keptArtId: null, library: false }]), 8)).toEqual([
      { target, coverId: 8, keptArtId: 4 },
    ]);
  });
});

describe("ownArtNext", () => {
  it("brings the kept cover back, clears a Plisto cover with none kept, and leaves the user's own alone", () => {
    const prev = slotsOf({ kind: "tracks", ids: [1, 2, 3] }, [
      { coverId: 5, keptArtId: 4, library: true },
      { coverId: 5, keptArtId: null, library: true },
      { coverId: 7, keptArtId: null, library: false },
    ]);
    const next = ownArtNext(prev);
    expect(next.map((s) => [s.coverId, s.keptArtId])).toEqual([
      [4, null],
      [null, null],
      [7, null],
    ]);
    expect(changes(prev, next)).toBe(true);
  });

  it("changes nothing on an item already showing its own art", () => {
    const prev = slotsOf({ kind: "album", id: 1 }, [none]);
    expect(changes(prev, ownArtNext(prev))).toBe(false);
  });
});

describe("hasOwnArt", () => {
  it("counts art in the files, art kept behind a Plisto cover, and a bound image of the user's", () => {
    expect(hasOwnArt(state())).toBe(false);
    expect(hasOwnArt(state({ cover_id: 5, source: "library" }))).toBe(false);
    expect(hasOwnArt(state({ own_art: true }))).toBe(true);
    expect(hasOwnArt(state({ cover_id: 5, source: "library", kept_art_id: 4 }))).toBe(true);
    expect(hasOwnArt(state({ cover_id: 4, source: "imported" }))).toBe(true);
  });
});
