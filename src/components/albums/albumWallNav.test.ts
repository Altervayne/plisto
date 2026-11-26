import { describe, expect, it } from "vitest";

import { nextAlbumIndex } from "./albumWallNav";

describe("nextAlbumIndex", () => {
  it("steps one card left and right without wrapping", () => {
    expect(nextAlbumIndex(4, 10, 4, "ArrowRight")).toBe(5);
    expect(nextAlbumIndex(4, 10, 4, "ArrowLeft")).toBe(3);
    expect(nextAlbumIndex(0, 10, 4, "ArrowLeft")).toBe(0);
    expect(nextAlbumIndex(9, 10, 4, "ArrowRight")).toBe(9);
  });

  it("moves a row up and down by the column count", () => {
    expect(nextAlbumIndex(5, 10, 4, "ArrowUp")).toBe(1);
    expect(nextAlbumIndex(5, 10, 4, "ArrowDown")).toBe(9);
  });

  it("stays put when no row lies that way", () => {
    expect(nextAlbumIndex(2, 10, 4, "ArrowUp")).toBe(2);
    expect(nextAlbumIndex(7, 10, 4, "ArrowDown")).toBe(7);
  });

  it("jumps to the first and last card", () => {
    expect(nextAlbumIndex(5, 10, 4, "Home")).toBe(0);
    expect(nextAlbumIndex(5, 10, 4, "End")).toBe(9);
  });

  it("treats a bad column count as one column", () => {
    expect(nextAlbumIndex(2, 5, 0, "ArrowDown")).toBe(3);
  });

  it("clamps a stale current index", () => {
    expect(nextAlbumIndex(40, 5, 2, "ArrowLeft")).toBe(3);
  });

  it("ignores other keys and an empty wall", () => {
    expect(nextAlbumIndex(1, 5, 2, "a")).toBeNull();
    expect(nextAlbumIndex(0, 0, 2, "Home")).toBeNull();
  });
});
