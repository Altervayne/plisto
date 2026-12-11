// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { autoCoverLine } from "./autoCoverOnly";

// -- i18n Imports --
import { createT } from "../../i18n";

describe("autoCoverLine", () => {
  const en = createT("en");

  it("says nothing when no album exports without art", () => {
    expect(autoCoverLine(en, null)).toBeNull();
    expect(autoCoverLine(en, { count: 0, title: null })).toBeNull();
  });

  it("names the one album, then counts several", () => {
    expect(autoCoverLine(en, { count: 1, title: "Bootleg" })).toBe(
      "Bootleg has only an automatic cover, so it is exported without one.",
    );
    expect(autoCoverLine(en, { count: 3, title: "A" })).toBe(
      "3 albums have only an automatic cover, so they are exported without one.",
    );
  });

  it("falls back to the untitled word and reads in French", () => {
    expect(autoCoverLine(en, { count: 1, title: null })).toContain("Untitled");
    expect(autoCoverLine(createT("fr"), { count: 1, title: "Bootleg" })).toContain("Bootleg");
  });
});
