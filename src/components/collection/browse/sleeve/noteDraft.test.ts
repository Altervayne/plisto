// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { NOTE_MAX, clampNote, noteBody, noteDirty } from "./noteDraft";

describe("noteBody", () => {
  it("trims the draft", () => {
    expect(noteBody("  Found on the ferry.  \n")).toBe("Found on the ferry.");
  });

  it("reads a blank draft as no note", () => {
    expect(noteBody("")).toBeNull();
    expect(noteBody(" \n\t ")).toBeNull();
  });

  it("keeps inner line breaks", () => {
    expect(noteBody("one\ntwo")).toBe("one\ntwo");
  });

  it("caps a long draft at the limit", () => {
    expect(Array.from(noteBody("a".repeat(NOTE_MAX + 40)) ?? "").length).toBe(NOTE_MAX);
  });
});

describe("clampNote", () => {
  it("counts characters, not code units", () => {
    const pasted = "\u{1F3B5}".repeat(NOTE_MAX + 3);
    expect(Array.from(clampNote(pasted)).length).toBe(NOTE_MAX);
  });

  it("leaves a short text alone", () => {
    expect(clampNote("hello")).toBe("hello");
  });
});

describe("noteDirty", () => {
  it("is clean when the trimmed draft is the stored note", () => {
    expect(noteDirty("  same ", "same")).toBe(false);
    expect(noteDirty("", null)).toBe(false);
    expect(noteDirty("   ", null)).toBe(false);
  });

  it("is dirty for a changed, new or cleared note", () => {
    expect(noteDirty("changed", "same")).toBe(true);
    expect(noteDirty("new", null)).toBe(true);
    expect(noteDirty("", "same")).toBe(true);
  });
});
