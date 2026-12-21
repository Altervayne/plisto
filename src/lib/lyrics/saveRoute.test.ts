// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { holdsLyrics, saveRoute } from "./saveRoute";

describe("holdsLyrics", () => {
  it("reads the table by the format of the extension", () => {
    expect(holdsLyrics(["mp3"], "mp3")).toBe(true);
    expect(holdsLyrics(["m4a"], "m4b")).toBe(true);
    expect(holdsLyrics(["mp3"], "flac")).toBe(false);
  });

  it("holds nothing while the table is empty or the container has no writer", () => {
    expect(holdsLyrics([], "mp3")).toBe(false);
    expect(holdsLyrics(["mp3"], "ogg")).toBe(false);
  });
});

describe("saveRoute", () => {
  it("saves beside the file for the default target, whatever the format", () => {
    for (const hasSidecar of [true, false]) {
      for (const canHold of [true, false]) {
        expect(saveRoute({ target: "sidecar", hasSidecar, canHold })).toEqual({
          writes: "sidecar",
          line: null,
          showTarget: false,
        });
      }
    }
  });

  it("writes the tags for In the file when the format can hold lyrics", () => {
    expect(saveRoute({ target: "tags", hasSidecar: false, canHold: true })).toMatchObject({ writes: "tags", line: null });
  });

  it("blocks In the file on a format that cannot hold lyrics", () => {
    expect(saveRoute({ target: "tags", hasSidecar: false, canHold: false })).toEqual({
      writes: "none",
      line: "format",
      showTarget: true,
    });
  });

  it("saves an existing .lrc to the .lrc under In the file, with no format line", () => {
    expect(saveRoute({ target: "tags", hasSidecar: true, canHold: false })).toEqual({
      writes: "sidecar",
      line: null,
      showTarget: false,
    });
  });

  it("writes both for Both when the format can hold lyrics", () => {
    expect(saveRoute({ target: "both", hasSidecar: false, canHold: true })).toMatchObject({ writes: "both", line: null });
    expect(saveRoute({ target: "both", hasSidecar: true, canHold: true })).toMatchObject({ writes: "both", line: null });
  });

  it("saves the .lrc only for Both on a format that cannot hold lyrics, and says so", () => {
    expect(saveRoute({ target: "both", hasSidecar: false, canHold: false })).toEqual({
      writes: "sidecar",
      line: "onlyLrc",
      showTarget: true,
    });
  });
});

describe("saveRoute for lyrics read from a tag field", () => {
  it("goes back to the field whatever the target says, when the format can hold lyrics", () => {
    for (const target of ["sidecar", "tags", "both"] as const) {
      expect(saveRoute({ target, hasSidecar: false, canHold: true, fromTagField: true }).writes).toBe("tags");
    }
  });

  it("lets an existing .lrc win first", () => {
    expect(saveRoute({ target: "sidecar", hasSidecar: true, canHold: true, fromTagField: true }).writes).toBe("sidecar");
    expect(saveRoute({ target: "tags", hasSidecar: true, canHold: true, fromTagField: true }).writes).toBe("sidecar");
    expect(saveRoute({ target: "both", hasSidecar: true, canHold: true, fromTagField: true }).writes).toBe("both");
  });

  it("falls back to the target rule when the format cannot hold lyrics", () => {
    expect(saveRoute({ target: "sidecar", hasSidecar: false, canHold: false, fromTagField: true }).writes).toBe("sidecar");
    expect(saveRoute({ target: "tags", hasSidecar: false, canHold: false, fromTagField: true }).writes).toBe("none");
  });
});
