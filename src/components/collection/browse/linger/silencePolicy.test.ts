import { describe, expect, it } from "vitest";
import { slideMay, snippetMay } from "./silencePolicy";
import type { SnippetGate } from "./silencePolicy";

const open: SnippetGate = {
  slide: true,
  snippet: true,
  playerEnabled: true,
  trackId: null,
  queueLen: 0,
  stream: false,
  holding: false,
  takeover: false,
  ownSounding: false,
};

describe("snippetMay", () => {
  it("allows an empty Player with both toggles on", () => {
    expect(snippetMay(open)).toBe(true);
  });

  it("stays silent for a loaded track, paused or not, a queue or a stream", () => {
    expect(snippetMay({ ...open, trackId: 4 })).toBe(false);
    expect(snippetMay({ ...open, queueLen: 3 })).toBe(false);
    expect(snippetMay({ ...open, stream: true })).toBe(false);
  });

  it("stays silent while a hold stands or waits, the player is off or a toggle is off", () => {
    expect(snippetMay({ ...open, holding: true })).toBe(false);
    expect(snippetMay({ ...open, playerEnabled: false })).toBe(false);
    expect(snippetMay({ ...open, snippet: false })).toBe(false);
    expect(snippetMay({ ...open, slide: false })).toBe(false);
  });

  it("stays silent during a plugin takeover", () => {
    expect(snippetMay({ ...open, takeover: true })).toBe(false);
  });

  it("our own sounding snippet does not count as a stream, but never overrides a loaded track", () => {
    expect(snippetMay({ ...open, stream: true, ownSounding: true })).toBe(true);
    expect(snippetMay({ ...open, trackId: 4, ownSounding: true })).toBe(false);
    expect(snippetMay({ ...open, holding: true, ownSounding: true })).toBe(false);
  });
});

describe("slideMay", () => {
  it("needs the toggle and motion", () => {
    expect(slideMay({ slide: true, reduced: false })).toBe(true);
    expect(slideMay({ slide: true, reduced: true })).toBe(false);
    expect(slideMay({ slide: false, reduced: false })).toBe(false);
  });
});
