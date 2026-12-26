// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { changeOf, neighbourOf, panelStands } from "./genrePanel";

// -- Utils Imports --
import { genreRows } from "../../../state/genres/genreLibrary.fixture";

const merge = (target_id: number, source: number) => ({ kind: "merge", groups: [{ target_id, source_ids: [source] }] });

describe("changeOf", () => {
  it("merges the open genre into the picked one, or removes it", () => {
    expect(changeOf(1, { kind: "pick" })).toBeNull();
    expect(changeOf(1, { kind: "merge", targetId: 2 })).toEqual(merge(2, 1));
    expect(changeOf(1, { kind: "remove" })).toEqual({ kind: "remove", genre_ids: [1] });
  });

  it("merges a close pair into the name kept, whichever it is", () => {
    expect(changeOf(1, { kind: "near", otherId: 2, keepId: 2 })).toEqual(merge(2, 1));
    expect(changeOf(1, { kind: "near", otherId: 2, keepId: 1 })).toEqual(merge(1, 2));
  });
});

describe("panelStands", () => {
  it("falls when the other genre is gone", () => {
    const genres = genreRows("Rock:1", "Pop:1");
    expect(panelStands({ kind: "merge", targetId: 2 }, genres)).toBe(true);
    expect(panelStands({ kind: "merge", targetId: 3 }, genres)).toBe(false);
    expect(panelStands({ kind: "near", otherId: 3, keepId: 1 }, genres)).toBe(false);
    expect(panelStands({ kind: "remove" }, genres)).toBe(true);
  });
});

describe("neighbourOf", () => {
  it("takes the next genre, the one before at the end, and none when alone", () => {
    const genres = genreRows("A:1", "B:1", "C:1");
    expect(neighbourOf(2, genres)).toBe(3);
    expect(neighbourOf(3, genres)).toBe(2);
    expect(neighbourOf(1, genreRows("A:1"))).toBeNull();
    expect(neighbourOf(9, genres)).toBeNull();
  });
});
