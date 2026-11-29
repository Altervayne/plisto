// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { ratableReason } from "./useRatable";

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
