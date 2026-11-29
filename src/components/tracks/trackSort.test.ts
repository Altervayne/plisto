// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { SORT_COLUMN, SORT_FIELDS, activeSort, applySort, pickSort } from "./trackSort";

describe("activeSort", () => {
  it("reads the field and direction from the first sort term", () => {
    expect(activeSort([{ id: SORT_COLUMN.album, desc: true }])).toEqual({
      field: "album",
      desc: true,
    });
  });

  it("returns null when unsorted", () => {
    expect(activeSort([])).toBeNull();
  });

  it("returns null when sorted on a column cards do not offer", () => {
    expect(activeSort([{ id: "filename", desc: false }])).toBeNull();
  });
});

describe("applySort", () => {
  it("builds a single sort term on the field's column", () => {
    expect(applySort("year", true)).toEqual([{ id: SORT_COLUMN.year, desc: true }]);
  });

  it("round-trips through activeSort", () => {
    expect(activeSort(applySort("artist", false))).toEqual({ field: "artist", desc: false });
  });
});

describe("rating sort", () => {
  it("maps the card field to the rating column and back", () => {
    expect(SORT_FIELDS).toContain("rating");
    expect(applySort("rating", true)).toEqual([{ id: "rating", desc: true }]);
    expect(activeSort([{ id: "rating", desc: true }])).toEqual({ field: "rating", desc: true });
  });
});

describe("pickSort", () => {
  it("lands a first Rating pick descending, other fields ascending", () => {
    expect(pickSort([], "rating")).toEqual([{ id: "rating", desc: true }]);
    expect(pickSort([], "title")).toEqual([{ id: SORT_COLUMN.title, desc: false }]);
  });

  it("keeps the current direction when switching to another field", () => {
    expect(pickSort([{ id: SORT_COLUMN.title, desc: true }], "year")).toEqual([
      { id: SORT_COLUMN.year, desc: true },
    ]);
  });

  it("does nothing when re-picking the active field", () => {
    expect(pickSort([{ id: "rating", desc: false }], "rating")).toBeNull();
  });
});
