// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { saveErrorCode, savedPlace } from "./saveOutcome";

describe("saveErrorCode", () => {
  it("reads the backend's refusal codes", () => {
    expect(saveErrorCode({ code: "inside_library", message: "x" })).toBe("inside_library");
    expect(saveErrorCode({ code: "invalid", message: "x" })).toBe("invalid");
    expect(saveErrorCode({ code: "io", message: "x" })).toBe("io");
  });

  it("reads anything else as a write failure", () => {
    expect(saveErrorCode(new Error("no 2d context"))).toBe("io");
    expect(saveErrorCode("plain text")).toBe("io");
    expect(saveErrorCode({ code: "other" })).toBe("io");
    expect(saveErrorCode(null)).toBe("io");
  });
});

describe("savedPlace", () => {
  it("splits a Windows path into its folder and name", () => {
    expect(savedPlace("C:\\Users\\me\\Pictures\\My 2027 in Plisto.png")).toEqual({
      folder: "Pictures",
      name: "My 2027 in Plisto.png",
    });
  });

  it("splits a forward-slash path the same way", () => {
    expect(savedPlace("/home/me/Images/year.png")).toEqual({ folder: "Images", name: "year.png" });
  });

  it("has no folder for a bare name", () => {
    expect(savedPlace("year.png")).toEqual({ folder: "", name: "year.png" });
  });
});
