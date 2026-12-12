// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { isCoverImage, keepImageFiles } from "./imageFiles";

describe("keepImageFiles", () => {
  it("keeps the image extensions in any case and drops the rest", () => {
    const paths = ["C:\\a\\Cover.JPG", "C:\\a\\b.png", "/x/y.webp", "C:\\a\\song.flac", "C:\\a\\folder", "C:\\a\\.png"];
    expect(keepImageFiles(paths)).toEqual(["C:\\a\\Cover.JPG", "C:\\a\\b.png", "/x/y.webp"]);
  });

  it("reads the extension off the file name, not a dotted folder", () => {
    expect(isCoverImage("C:\\art.jpg\\notes")).toBe(false);
  });
});
