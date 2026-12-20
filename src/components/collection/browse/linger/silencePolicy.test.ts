import { describe, expect, it } from "vitest";
import { needleMay, slideMay, snippetMay } from "./silencePolicy";
import type { SnippetGate } from "./silencePolicy";

const open: SnippetGate = {
  slide: true,
  snippet: true,
  playerEnabled: true,
  trackId: null,
  playing: false,
  stream: false,
  holding: false,
  takeover: false,
  ownSounding: false,
};

describe("snippetMay", () => {
  it("allows an empty Player with both toggles on", () => {
    expect(snippetMay(open)).toBe(true);
  });

  it("stays silent for a playing track or a stream", () => {
    expect(snippetMay({ ...open, trackId: 4, playing: true })).toBe(false);
    expect(snippetMay({ ...open, stream: true })).toBe(false);
  });

  it("may borrow the engine from a paused track", () => {
    expect(snippetMay({ ...open, trackId: 4 })).toBe(true);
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

  it("our own sounding snippet does not count as a stream, but never overrides a playing track", () => {
    expect(snippetMay({ ...open, stream: true, ownSounding: true })).toBe(true);
    expect(snippetMay({ ...open, trackId: 4, playing: true, ownSounding: true })).toBe(false);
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

describe("needleMay", () => {
  const { snippet: _snippet, ...gate } = open;

  it("sounds with the snippet toggle off, under every other rule", () => {
    expect(needleMay(gate)).toBe(true);
    expect(needleMay({ ...gate, trackId: 4, playing: true })).toBe(false);
    expect(needleMay({ ...gate, stream: true })).toBe(false);
    expect(needleMay({ ...gate, holding: true })).toBe(false);
    expect(needleMay({ ...gate, takeover: true })).toBe(false);
    expect(needleMay({ ...gate, playerEnabled: false })).toBe(false);
    expect(needleMay({ ...gate, slide: false })).toBe(false);
  });

  it("replaces its own sounding snippet", () => {
    expect(needleMay({ ...gate, stream: true, ownSounding: true })).toBe(true);
  });
});
