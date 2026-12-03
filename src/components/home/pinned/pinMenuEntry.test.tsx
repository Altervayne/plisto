// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { pinMenuEntry, pinMenuLabel } from "./pinMenuEntry";

// -- Type Imports --
import type { PinPick } from "../../../state/pins/pinPicks";

const track: PinPick = { kind: "track", id: 1 };
const album: PinPick = { kind: "album", id: 2 };
const open = { blocked: false, tip: undefined };

describe("pinMenuEntry", () => {
  it("opens a side panel and stays clickable once the boxes have loaded", () => {
    const entry = pinMenuEntry("Add to pinned box...", [track], "Song", open);
    expect(entry.panel).toBeTypeOf("function");
    expect(entry.disabled).toBe(false);
    expect(entry.label).toBe("Add to pinned box...");
  });

  it("is disabled with its reason, not hidden, while the boxes have not loaded", () => {
    const entry = pinMenuEntry("Add to pinned box...", [track], "Song", { blocked: true, tip: "Not yet" });
    expect(entry.disabled).toBe(true);
    expect(entry.tooltip).toBe("Not yet");
    expect(entry.panel).toBeTypeOf("function");
  });
});

describe("pinMenuLabel", () => {
  it("names a lone album and nothing else", () => {
    expect(pinMenuLabel([album], "Add to pinned box...", "Add album to pinned box...")).toBe(
      "Add album to pinned box...",
    );
    expect(pinMenuLabel([track], "Add to pinned box...", "Add album to pinned box...")).toBe("Add to pinned box...");
    expect(pinMenuLabel([album, track], "Add to pinned box...", "Add album to pinned box...")).toBe(
      "Add to pinned box...",
    );
  });
});
